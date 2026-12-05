use std::io::{Cursor, Read};

use quick_xml::events::Event;
use quick_xml::Reader;
use serde::Serialize;
use zip::ZipArchive;

use crate::{NexoraError, Result};

const MAX_TEXT_CHARS: usize = 300_000;
const MAX_ZIP_ENTRIES: usize = 80;
const MAX_ZIP_ENTRY_BYTES: u64 = 8 * 1024 * 1024;

#[derive(Debug, Clone, Serialize)]
pub struct DocumentExtractResult {
    pub file_name: String,
    pub format: String,
    pub method: String,
    pub text: String,
    pub char_count: usize,
    pub word_count: usize,
    pub sections: usize,
    pub warnings: Vec<String>,
    pub needs_ocr: bool,
    pub ocr_kind: Option<String>,
}

#[derive(Debug, Clone)]
pub struct EmbeddedImage {
    pub name: String,
    pub mime: String,
    pub bytes: Vec<u8>,
}

pub fn extract_document(file_name: &str, bytes: &[u8], mode: &str) -> Result<DocumentExtractResult> {
    if bytes.is_empty() {
        return Err(NexoraError::Validation("file kosong".to_string()));
    }
    let ext = extension(file_name);
    let mode = normalize_mode(mode);
    if is_legacy_ole(bytes, &ext) {
        return Err(NexoraError::Validation(
            "Format lama .doc/.ppt/.xls biner belum didukung. Simpan ulang sebagai .docx/.pptx/.xlsx atau PDF lalu coba lagi.".to_string(),
        ));
    }
    if is_pdf(bytes, &ext) {
        return Ok(extract_pdf(file_name, bytes, mode));
    }
    if let Some(mime) = image_mime(bytes, &ext) {
        let mut result = base_result(file_name, "Gambar", "OCR gambar");
        result.needs_ocr = mode != "text";
        result.ocr_kind = Some("image".to_string());
        if mode == "text" {
            result.warnings.push("Mode teks saja aktif; gambar membutuhkan OCR.".to_string());
        } else {
            result.warnings.push(format!("Gambar {mime} akan dibaca dengan OCR on-device."));
        }
        refresh_counts(&mut result);
        return Ok(result);
    }
    if is_zip(bytes, &ext) {
        return extract_zip_document(file_name, bytes, mode, 0);
    }
    if is_text_extension(&ext) || looks_like_text(bytes) {
        let text = extract_text_file(bytes, &ext);
        let format = match ext.as_str() {
            "html" | "htm" => "HTML",
            "xml" => "XML",
            "rtf" => "RTF",
            "csv" | "tsv" => "CSV/TSV",
            "json" => "JSON",
            "md" | "markdown" => "Markdown",
            _ => "Teks",
        };
        let mut result = base_result(file_name, format, "Ekstraksi teks");
        result.text = text;
        result.sections = 1;
        refresh_counts(&mut result);
        return Ok(result);
    }
    Err(NexoraError::Validation(format!(
        "Ekstensi .{} belum didukung. Format yang didukung: gambar, PDF, DOCX, PPTX, XLSX, ODT, ODS, ODP, EPUB, TXT, MD, CSV, JSON, XML, HTML, RTF, dan ZIP berisi dokumen.",
        if ext.is_empty() { "tidak dikenal" } else { &ext }
    )))
}

pub fn embedded_images(file_name: &str, bytes: &[u8], limit: usize) -> Vec<EmbeddedImage> {
    if !is_zip(bytes, &extension(file_name)) {
        return Vec::new();
    }
    let mut images = Vec::new();
    let Ok(mut archive) = ZipArchive::new(Cursor::new(bytes)) else { return images };
    for index in 0..archive.len() {
        if images.len() >= limit { break; }
        let Ok(mut entry) = archive.by_index(index) else { continue };
        let name = entry.name().to_string();
        let ext = extension(&name);
        if !matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp") { continue; }
        if entry.size() == 0 || entry.size() > 10 * 1024 * 1024 { continue; }
        let mut data = Vec::new();
        if entry.read_to_end(&mut data).is_err() { continue; }
        let mime = image_mime(&data, &ext).unwrap_or("image/png").to_string();
        images.push(EmbeddedImage { name, mime, bytes: data });
    }
    images
}

pub fn refresh_counts(result: &mut DocumentExtractResult) {
    if result.text.chars().count() > MAX_TEXT_CHARS {
        result.text = result.text.chars().take(MAX_TEXT_CHARS).collect();
        result.warnings.push("Hasil teks dipotong pada 300.000 karakter agar UI tetap ringan.".to_string());
    }
    result.text = normalize_text(&result.text);
    result.char_count = result.text.chars().count();
    result.word_count = result.text.split_whitespace().count();
}

fn extract_pdf(file_name: &str, bytes: &[u8], mode: &str) -> DocumentExtractResult {
    let mut result = base_result(file_name, "PDF", "Text layer PDF");
    match pdf_extract::extract_text_from_mem_by_pages(bytes) {
        Ok(pages) => {
            result.sections = pages.len();
            let mut text = String::new();
            for (index, page) in pages.iter().enumerate() {
                let page_text = normalize_text(page);
                if page_text.is_empty() { continue; }
                if !text.is_empty() { text.push_str("\n\n"); }
                text.push_str(&format!("--- Halaman {} ---\n{}", index + 1, page_text));
            }
            result.text = text;
            let chars = result.text.chars().count();
            if mode == "ocr" {
                result.needs_ocr = true;
                result.ocr_kind = Some("pdf".to_string());
                result.method = "OCR PDF".to_string();
            } else if mode == "auto" && chars < 200 {
                result.needs_ocr = true;
                result.ocr_kind = Some("pdf".to_string());
                result.warnings.push("Text layer PDF kosong atau sangat sedikit; OCR halaman PDF akan dicoba.".to_string());
            } else if chars == 0 {
                result.warnings.push("PDF tidak memiliki text layer yang terbaca.".to_string());
            }
        }
        Err(err) => {
            result.method = "OCR PDF".to_string();
            result.needs_ocr = mode != "text";
            result.ocr_kind = Some("pdf".to_string());
            result.warnings.push(format!("Text layer PDF tidak terbaca ({err:?}); OCR halaman PDF akan dicoba."));
        }
    }
    refresh_counts(&mut result);
    result
}

fn extract_zip_document(file_name: &str, bytes: &[u8], mode: &str, depth: usize) -> Result<DocumentExtractResult> {
    let mut archive = ZipArchive::new(Cursor::new(bytes)).map_err(|err| NexoraError::Validation(format!("arsip ZIP tidak terbaca: {err}")))?;
    let names: Vec<String> = (0..archive.len()).filter_map(|index| archive.by_index(index).ok().map(|entry| entry.name().to_string())).collect();
    let format = detect_zip_format(&names, &extension(file_name));
    let mut result = base_result(file_name, format, "Ekstraksi dokumen");
    let mut parts: Vec<String> = Vec::new();

    match format {
        "DOCX" => {
            let mut entries = names.iter().filter(|name| {
                name.as_str() == "word/document.xml"
                    || name.starts_with("word/header")
                    || name.starts_with("word/footer")
                    || matches!(name.as_str(), "word/footnotes.xml" | "word/endnotes.xml" | "word/comments.xml")
            }).cloned().collect::<Vec<_>>();
            entries.sort();
            for entry in entries {
                if let Some(xml) = read_zip_text(&mut archive, &entry) {
                    let text = extract_xml_text(&xml);
                    if !text.is_empty() { parts.push(text); }
                }
            }
        }
        "PPTX" => {
            let mut slides = names.iter().filter(|name| name.starts_with("ppt/slides/slide") && name.ends_with(".xml")).cloned().collect::<Vec<_>>();
            slides.sort_by_key(|name| numeric_suffix(name));
            for (index, entry) in slides.iter().enumerate() {
                if let Some(xml) = read_zip_text(&mut archive, entry) {
                    let text = extract_xml_text(&xml);
                    if !text.is_empty() { parts.push(format!("--- Slide {} ---\n{}", index + 1, text)); }
                }
            }
            let mut notes = names.iter().filter(|name| name.starts_with("ppt/notesSlides/notesSlide") && name.ends_with(".xml")).cloned().collect::<Vec<_>>();
            notes.sort_by_key(|name| numeric_suffix(name));
            for entry in notes {
                if let Some(xml) = read_zip_text(&mut archive, &entry) {
                    let text = extract_xml_text(&xml);
                    if !text.is_empty() { parts.push(format!("Catatan slide:\n{text}")); }
                }
            }
        }
        "XLSX" => {
            let shared = read_zip_text(&mut archive, "xl/sharedStrings.xml").map(|xml| parse_shared_strings(&xml)).unwrap_or_default();
            let sheet_names = parse_workbook_sheet_names(&mut archive);
            let mut sheets = names.iter().filter(|name| name.starts_with("xl/worksheets/sheet") && name.ends_with(".xml")).cloned().collect::<Vec<_>>();
            sheets.sort_by_key(|name| numeric_suffix(name));
            for (index, entry) in sheets.iter().enumerate() {
                if let Some(xml) = read_zip_text(&mut archive, entry) {
                    let text = parse_xlsx_sheet(&xml, &shared);
                    if !text.is_empty() {
                        let label = sheet_names.get(index).cloned().unwrap_or_else(|| format!("Sheet {}", index + 1));
                        parts.push(format!("--- {label} ---\n{text}"));
                    }
                }
            }
        }
        "ODT" | "ODS" | "ODP" => {
            if let Some(xml) = read_zip_text(&mut archive, "content.xml") {
                let text = extract_xml_text(&xml);
                if !text.is_empty() { parts.push(text); }
            }
        }
        "EPUB" => {
            let mut entries = names.iter().filter(|name| {
                let lower = name.to_lowercase();
                lower.ends_with(".xhtml") || lower.ends_with(".html") || lower.ends_with(".htm")
            }).cloned().collect::<Vec<_>>();
            entries.sort();
            for entry in entries {
                if let Some(xml) = read_zip_text(&mut archive, &entry) {
                    let text = extract_xml_text(&xml);
                    if !text.is_empty() { parts.push(text); }
                }
            }
        }
        _ => {
            if depth > 0 {
                result.warnings.push("ZIP bersarang dilewati agar ekstraksi tetap aman.".to_string());
            } else {
                let mut processed = 0usize;
                for index in 0..archive.len() {
                    if processed >= MAX_ZIP_ENTRIES { break; }
                    let (entry_name, entry_bytes) = {
                        let Ok(mut entry) = archive.by_index(index) else { continue };
                        if entry.is_dir() || entry.size() > MAX_ZIP_ENTRY_BYTES { continue; }
                        let mut data = Vec::new();
                        if entry.read_to_end(&mut data).is_err() { continue; }
                        (entry.name().to_string(), data)
                    };
                    processed += 1;
                    match extract_document(&entry_name, &entry_bytes, mode) {
                        Ok(child) => {
                            if child.needs_ocr {
                                result.warnings.push(format!("{entry_name}: membutuhkan OCR terpisah."));
                            }
                            if !child.text.trim().is_empty() {
                                parts.push(format!("--- {entry_name} ---\n{}", child.text));
                            }
                        }
                        Err(err) => result.warnings.push(format!("{entry_name}: {err}")),
                    }
                }
                result.method = "Ekstraksi arsip ZIP".to_string();
            }
        }
    }

    result.sections = parts.len();
    result.text = parts.join("\n\n");
    let image_count = names.iter().filter(|name| matches!(extension(name).as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp")).count();
    if image_count > 0 && mode != "text" && (mode == "ocr" || result.text.chars().count() < 200) {
        result.needs_ocr = true;
        result.ocr_kind = Some("embedded_images".to_string());
        result.warnings.push(format!("Dokumen berisi {image_count} gambar; OCR gambar tertanam akan dicoba."));
    }
    if result.text.trim().is_empty() && !result.needs_ocr {
        result.warnings.push("Tidak ada teks yang ditemukan di dokumen.".to_string());
    }
    refresh_counts(&mut result);
    Ok(result)
}

fn read_zip_text(archive: &mut ZipArchive<Cursor<&[u8]>>, name: &str) -> Option<String> {
    let mut entry = archive.by_name(name).ok()?;
    if entry.size() > MAX_ZIP_ENTRY_BYTES { return None; }
    let mut bytes = Vec::new();
    entry.read_to_end(&mut bytes).ok()?;
    Some(decode_text_bytes(&bytes))
}

fn parse_workbook_sheet_names(archive: &mut ZipArchive<Cursor<&[u8]>>) -> Vec<String> {
    let Some(xml) = read_zip_text(archive, "xl/workbook.xml") else { return Vec::new() };
    let mut names = Vec::new();
    let mut reader = Reader::from_str(&xml);
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) | Ok(Event::Empty(e)) => {
                if local_name(e.name().as_ref()) == "sheet" {
                    for attr in e.attributes().flatten() {
                        if local_name(attr.key.as_ref()) == "name" {
                            names.push(decode_entities(attr.value.as_ref()));
                        }
                    }
                }
            }
            Ok(Event::Eof) => break,
            Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    names
}

fn parse_shared_strings(xml: &str) -> Vec<String> {
    let mut strings = Vec::new();
    let mut current = String::new();
    let mut in_si = false;
    let mut in_t = false;
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(false);
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => {
                let local = local_name(e.name().as_ref());
                if local == "si" { in_si = true; current.clear(); }
                if local == "t" { in_t = true; }
            }
            Ok(Event::Text(e)) => {
                if in_si && in_t {
                    current.push_str(&xml_text(e.as_ref()));
                }
            }
            Ok(Event::GeneralRef(e)) => {
                if in_si && in_t { current.push_str(&resolve_ref(e.as_ref())); }
            }
            Ok(Event::End(e)) => {
                let local = local_name(e.name().as_ref());
                if local == "t" { in_t = false; }
                if local == "si" { in_si = false; strings.push(current.trim().to_string()); }
            }
            Ok(Event::Eof) => break,
            Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    strings
}

fn parse_xlsx_sheet(xml: &str, shared: &[String]) -> String {
    let mut rows: Vec<String> = Vec::new();
    let mut row: Vec<String> = Vec::new();
    let mut cell_type = String::new();
    let mut cell_text = String::new();
    let mut capture = false;
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(false);
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => {
                let local = local_name(e.name().as_ref());
                if local == "row" { row.clear(); }
                if local == "c" {
                    cell_type.clear(); cell_text.clear();
                    for attr in e.attributes().flatten() {
                        if local_name(attr.key.as_ref()) == "t" { cell_type = attr.value.to_string(); }
                    }
                }
                if local == "v" || local == "t" { capture = true; }
            }
            Ok(Event::Text(e)) => {
                if capture {
                    cell_text.push_str(&xml_text(e.as_ref()));
                }
            }
            Ok(Event::GeneralRef(e)) => {
                if capture { cell_text.push_str(&resolve_ref(e.as_ref())); }
            }
            Ok(Event::End(e)) => {
                let local = local_name(e.name().as_ref());
                if local == "v" || local == "t" { capture = false; }
                if local == "c" {
                    let value = if cell_type == "s" {
                        cell_text.trim().parse::<usize>().ok().and_then(|index| shared.get(index).cloned()).unwrap_or_else(|| cell_text.trim().to_string())
                    } else {
                        cell_text.trim().to_string()
                    };
                    row.push(value);
                }
                if local == "row" {
                    while row.last().map(|value| value.is_empty()).unwrap_or(false) { row.pop(); }
                    if row.iter().any(|value| !value.is_empty()) { rows.push(row.join("\t")); }
                }
            }
            Ok(Event::Eof) => break,
            Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    normalize_text(&rows.join("\n"))
}

fn extract_text_file(bytes: &[u8], ext: &str) -> String {
    let text = decode_text_bytes(bytes);
    match ext {
        "html" | "htm" | "xml" => extract_xml_text(&text),
        "rtf" => extract_rtf_text(&text),
        "json" => serde_json::from_str::<serde_json::Value>(&text).map(|value| serde_json::to_string_pretty(&value).unwrap_or(text.clone())).unwrap_or(text),
        _ => text,
    }
}

fn extract_xml_text(xml: &str) -> String {
    match extract_xml_text_quick(xml) {
        Ok(text) if !text.trim().is_empty() => text,
        _ => strip_markup(xml),
    }
}

fn extract_xml_text_quick(xml: &str) -> std::result::Result<String, String> {
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(false);
    let mut buf = Vec::new();
    let mut out = String::new();
    let mut stack: Vec<String> = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => {
                let local = local_name(e.name().as_ref());
                if matches!(local.as_str(), "p" | "h" | "row" | "tr" | "li" | "div" | "slide" | "page") { push_newline(&mut out); }
                stack.push(local);
            }
            Ok(Event::Empty(e)) => {
                let local = local_name(e.name().as_ref());
                if local == "tab" { out.push('\t'); }
                if local == "br" || local == "line-break" { push_newline(&mut out); }
            }
            Ok(Event::Text(e)) => {
                if stack.iter().any(|name| matches!(name.as_str(), "script" | "style" | "instrtext" | "f")) { continue; }
                append_text(&mut out, &xml_text(e.as_ref()));
            }
            Ok(Event::GeneralRef(e)) => {
                if stack.iter().any(|name| matches!(name.as_str(), "script" | "style" | "instrtext" | "f")) { continue; }
                append_text(&mut out, &resolve_ref(e.as_ref()));
            }
            Ok(Event::CData(e)) => {
                append_text(&mut out, e.as_ref());
            }
            Ok(Event::End(e)) => {
                let local = local_name(e.name().as_ref());
                if matches!(local.as_str(), "tc" | "td" | "th" | "cell") { out.push('\t'); }
                if matches!(local.as_str(), "p" | "h" | "row" | "tr" | "li" | "div" | "slide" | "page") { push_newline(&mut out); }
                stack.pop();
            }
            Ok(Event::Eof) => break,
            Err(err) => return Err(err.to_string()),
            _ => {}
        }
        buf.clear();
    }
    Ok(normalize_text(&out))
}

fn strip_markup(input: &str) -> String {
    let mut out = String::new();
    let mut in_tag = false;
    let mut tag = String::new();
    for ch in input.chars() {
        if ch == '<' { in_tag = true; tag.clear(); continue; }
        if ch == '>' {
            in_tag = false;
            let lower = tag.to_lowercase();
            if lower.contains("/p") || lower.contains("br") || lower.contains("/tr") || lower.contains("/li") || lower.contains("/div") { push_newline(&mut out); }
            if lower.contains("/td") || lower.contains("/th") { out.push('\t'); }
            continue;
        }
        if in_tag { tag.push(ch); } else { out.push(ch); }
    }
    normalize_text(&decode_entities(&out))
}

fn extract_rtf_text(input: &str) -> String {
    let chars: Vec<char> = input.chars().collect();
    let mut out = String::new();
    let mut index = 0usize;
    let mut skip_stack: Vec<bool> = vec![false];
    let mut uc_skip = 1usize;
    while index < chars.len() {
        let ch = chars[index];
        if ch == '{' { skip_stack.push(*skip_stack.last().unwrap_or(&false)); index += 1; continue; }
        if ch == '}' { skip_stack.pop(); index += 1; continue; }
        if ch == '\\' {
            index += 1;
            if index >= chars.len() { break; }
            let next = chars[index];
            if matches!(next, '\\' | '{' | '}') {
                if !skip_stack.last().copied().unwrap_or(false) { out.push(next); }
                index += 1; continue;
            }
            if next == '\'' {
                if index + 2 < chars.len() {
                    let hex: String = chars[index + 1..=index + 2].iter().collect();
                    if let Ok(value) = u8::from_str_radix(&hex, 16) {
                        if !skip_stack.last().copied().unwrap_or(false) { out.push(value as char); }
                    }
                    index += 3; continue;
                }
            }
            let mut word = String::new();
            while index < chars.len() && chars[index].is_ascii_alphabetic() { word.push(chars[index]); index += 1; }
            let mut number = String::new();
            if index < chars.len() && chars[index] == '-' { number.push('-'); index += 1; }
            while index < chars.len() && chars[index].is_ascii_digit() { number.push(chars[index]); index += 1; }
            if index < chars.len() && chars[index] == ' ' { index += 1; }
            if matches!(word.as_str(), "fonttbl" | "colortbl" | "stylesheet" | "info" | "generator" | "themedata") {
                if let Some(last) = skip_stack.last_mut() { *last = true; }
                continue;
            }
            if skip_stack.last().copied().unwrap_or(false) { continue; }
            match word.as_str() {
                "par" | "line" | "row" => push_newline(&mut out),
                "tab" | "cell" => out.push('\t'),
                "uc" => { uc_skip = number.parse().unwrap_or(1); }
                "u" => {
                    if let Ok(code) = number.parse::<i32>() {
                        let code = if code < 0 { code + 65536 } else { code };
                        if let Some(ch) = char::from_u32(code as u32) { out.push(ch); }
                        for _ in 0..uc_skip { if index < chars.len() && chars[index] != '\\' && chars[index] != '{' && chars[index] != '}' { index += 1; } }
                    }
                }
                _ => {}
            }
            continue;
        }
        if !skip_stack.last().copied().unwrap_or(false) && ch != '\r' { out.push(ch); }
        index += 1;
    }
    normalize_text(&out)
}

fn decode_text_bytes(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        return String::from_utf8_lossy(&bytes[3..]).to_string();
    }
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let units: Vec<u16> = bytes[2..].chunks_exact(2).map(|chunk| u16::from_le_bytes([chunk[0], chunk[1]])).collect();
        return String::from_utf16_lossy(&units);
    }
    if bytes.starts_with(&[0xFE, 0xFF]) {
        let units: Vec<u16> = bytes[2..].chunks_exact(2).map(|chunk| u16::from_be_bytes([chunk[0], chunk[1]])).collect();
        return String::from_utf16_lossy(&units);
    }
    match std::str::from_utf8(bytes) {
        Ok(text) => text.to_string(),
        Err(_) => bytes.iter().map(|byte| *byte as char).collect(),
    }
}

fn decode_entities(input: &str) -> String {
    input
        .replace("&nbsp;", " ")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&#39;", "'")
        .replace("&amp;", "&")
}

fn append_text(out: &mut String, text: &str) {
    if text.trim().is_empty() {
        if !out.is_empty() && !out.ends_with(' ') && !out.ends_with('\n') && !out.ends_with('\t') { out.push(' '); }
        return;
    }
    out.push_str(text);
}

fn push_newline(out: &mut String) {
    if !out.is_empty() && !out.ends_with('\n') { out.push('\n'); }
}

fn normalize_text(input: &str) -> String {
    let mut lines: Vec<String> = Vec::new();
    for line in input.replace('\r', "").lines() {
        let cleaned = line.split('\t').map(|part| part.split_whitespace().collect::<Vec<_>>().join(" ")).collect::<Vec<_>>().join("\t").trim().to_string();
        if cleaned.is_empty() {
            if lines.last().map(|last| !last.is_empty()).unwrap_or(false) { lines.push(String::new()); }
        } else {
            lines.push(cleaned);
        }
    }
    while lines.first().map(|line| line.is_empty()).unwrap_or(false) { lines.remove(0); }
    while lines.last().map(|line| line.is_empty()).unwrap_or(false) { lines.pop(); }
    lines.join("\n")
}

fn base_result(file_name: &str, format: &str, method: &str) -> DocumentExtractResult {
    DocumentExtractResult {
        file_name: file_name.to_string(),
        format: format.to_string(),
        method: method.to_string(),
        text: String::new(),
        char_count: 0,
        word_count: 0,
        sections: 0,
        warnings: Vec::new(),
        needs_ocr: false,
        ocr_kind: None,
    }
}

fn normalize_mode(mode: &str) -> &str {
    match mode {
        "text" => "text",
        "ocr" => "ocr",
        _ => "auto",
    }
}

fn extension(name: &str) -> String {
    name.rsplit('.').next().unwrap_or_default().to_lowercase()
}

fn is_pdf(bytes: &[u8], ext: &str) -> bool {
    ext == "pdf" || bytes.starts_with(b"%PDF")
}

fn is_zip(bytes: &[u8], ext: &str) -> bool {
    matches!(ext, "zip" | "docx" | "pptx" | "xlsx" | "odt" | "ods" | "odp" | "epub") || bytes.starts_with(&[0x50, 0x4B, 0x03, 0x04])
}

fn is_legacy_ole(bytes: &[u8], ext: &str) -> bool {
    matches!(ext, "doc" | "ppt" | "xls") || bytes.starts_with(&[0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1])
}

fn image_mime(bytes: &[u8], ext: &str) -> Option<&'static str> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G']) || ext == "png" { return Some("image/png"); }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) || matches!(ext, "jpg" | "jpeg") { return Some("image/jpeg"); }
    if (bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP") || ext == "webp" { return Some("image/webp"); }
    if bytes.starts_with(b"GIF") || ext == "gif" { return Some("image/gif"); }
    if bytes.starts_with(b"BM") || ext == "bmp" { return Some("image/bmp"); }
    if matches!(ext, "heic" | "heif") { return Some("image/heic"); }
    None
}

fn is_text_extension(ext: &str) -> bool {
    matches!(ext, "txt" | "md" | "markdown" | "csv" | "tsv" | "json" | "xml" | "html" | "htm" | "rtf" | "log" | "yaml" | "yml" | "toml" | "ini")
}

fn looks_like_text(bytes: &[u8]) -> bool {
    let sample = &bytes[..bytes.len().min(4096)];
    if sample.contains(&0) { return false; }
    let printable = sample.iter().filter(|byte| matches!(byte, 9 | 10 | 13 | 32..=126) || **byte >= 128).count();
    printable * 100 / sample.len().max(1) > 85
}

fn detect_zip_format(names: &[String], ext: &str) -> &'static str {
    if names.iter().any(|name| name == "word/document.xml") { return "DOCX"; }
    if names.iter().any(|name| name.starts_with("ppt/slides/slide")) { return "PPTX"; }
    if names.iter().any(|name| name.starts_with("xl/worksheets/sheet")) { return "XLSX"; }
    if names.iter().any(|name| name == "content.xml") {
        return match ext { "ods" => "ODS", "odp" => "ODP", _ => "ODT" };
    }
    if names.iter().any(|name| name == "META-INF/container.xml") || ext == "epub" { return "EPUB"; }
    "ZIP"
}

fn resolve_ref(name: &str) -> String {
    match name {
        "amp" => "&".to_string(),
        "lt" => "<".to_string(),
        "gt" => ">".to_string(),
        "quot" => "\"".to_string(),
        "apos" => "'".to_string(),
        "nbsp" => " ".to_string(),
        _ if name.starts_with("#x") || name.starts_with("#X") => u32::from_str_radix(&name[2..], 16).ok().and_then(char::from_u32).map(|ch| ch.to_string()).unwrap_or_default(),
        _ if name.starts_with('#') => name[1..].parse::<u32>().ok().and_then(char::from_u32).map(|ch| ch.to_string()).unwrap_or_default(),
        _ => String::new(),
    }
}

fn xml_text(raw: &str) -> String {
    quick_xml::escape::unescape(raw).map(|text| text.into_owned()).unwrap_or_else(|_| decode_entities(raw))
}

fn local_name(name: &str) -> String {
    name.rsplit(':').next().unwrap_or(name).to_lowercase()
}

fn numeric_suffix(name: &str) -> usize {
    let digits: String = name.chars().filter(|ch| ch.is_ascii_digit()).collect();
    digits.parse().unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    fn make_zip(entries: &[(&str, &str)]) -> Vec<u8> {
        let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
        let options = SimpleFileOptions::default();
        for (name, content) in entries {
            writer.start_file(*name, options).unwrap();
            writer.write_all(content.as_bytes()).unwrap();
        }
        writer.finish().unwrap().into_inner()
    }

    #[test]
    fn extracts_docx_and_pptx_text() {
        let docx = make_zip(&[("word/document.xml", "<w:document><w:body><w:p><w:r><w:t>Halo DOCX</w:t></w:r></w:p><w:p><w:r><w:t>Baris kedua</w:t></w:r></w:p></w:body></w:document>")]);
        let result = extract_document("dokumen.docx", &docx, "auto").unwrap();
        assert_eq!(result.format, "DOCX");
        assert!(result.text.contains("Halo DOCX"));
        assert!(result.text.contains("Baris kedua"));

        let pptx = make_zip(&[("ppt/slides/slide1.xml", "<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Judul Slide</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>")]);
        let result = extract_document("presentasi.pptx", &pptx, "auto").unwrap();
        assert_eq!(result.format, "PPTX");
        assert!(result.text.contains("Judul Slide"));
    }

    #[test]
    fn extracts_xlsx_shared_strings() {
        let xlsx = make_zip(&[
            ("xl/sharedStrings.xml", "<sst><si><t>Nama</t></si><si><t>NEXORA</t></si></sst>"),
            ("xl/workbook.xml", "<workbook><sheets><sheet name=\"Data\" sheetId=\"1\"/></sheets></workbook>"),
            ("xl/worksheets/sheet1.xml", "<worksheet><sheetData><row><c t=\"s\"><v>0</v></c><c t=\"s\"><v>1</v></c><c><v>42</v></c></row></sheetData></worksheet>"),
        ]);
        let result = extract_document("data.xlsx", &xlsx, "auto").unwrap();
        assert_eq!(result.format, "XLSX");
        assert!(result.text.contains("Nama\tNEXORA\t42"));
    }

    #[test]
    fn marks_images_and_scanned_pdf_for_ocr() {
        let image = extract_document("foto.png", &[0x89, b'P', b'N', b'G', 0x0D, 0x0A], "auto").unwrap();
        assert!(image.needs_ocr);
        assert_eq!(image.ocr_kind.as_deref(), Some("image"));

        let pdf = extract_document("scan.pdf", b"%PDF-1.4 invalid", "auto").unwrap();
        assert!(pdf.needs_ocr);
        assert_eq!(pdf.ocr_kind.as_deref(), Some("pdf"));
    }

    #[test]
    fn extracts_html_and_rtf() {
        let html = extract_document("a.html", b"<html><body><h1>Judul</h1><p>Isi &amp; teks</p><script>abaikan()</script></body></html>", "auto").unwrap();
        assert!(html.text.contains("Judul"));
        assert!(html.text.contains("Isi & teks"));
        assert!(!html.text.contains("abaikan"));

        let rtf = extract_document("a.rtf", br"{\rtf1\ansi Halo\par Dunia}", "auto").unwrap();
        assert!(rtf.text.contains("Halo"));
        assert!(rtf.text.contains("Dunia"));
    }
}
