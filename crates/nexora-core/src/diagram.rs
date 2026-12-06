use crate::{NexoraError, Result};
use chrono::Utc;
use serde::Serialize;
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Serialize)]
pub struct PdfDiagramSection {
    pub title: String,
    pub points: Vec<String>,
    pub keywords: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PdfDiagramResult {
    pub title: String,
    pub summary: String,
    pub keywords: Vec<String>,
    pub sections: Vec<PdfDiagramSection>,
    pub mermaid: String,
    pub node_count: usize,
    pub generated_at: String,
}

const STOPWORDS: &[&str] = &[
    "yang", "dan", "atau", "untuk", "dengan", "dari", "pada", "dalam", "adalah", "ini", "itu", "akan", "dapat", "tidak", "juga", "oleh", "sebagai", "telah", "lebih", "ada", "karena", "sehingga", "namun", "serta", "antara", "setelah", "sebelum", "ketika", "bagi", "para", "satu", "dua", "tiga", "the", "and", "for", "with", "from", "that", "this", "are", "was", "were", "will", "can", "not", "also", "into", "than", "then", "them", "they", "have", "has", "had", "been", "being", "about", "over", "under", "between", "through", "each", "other", "more", "most", "such", "only", "when", "where", "which", "while", "what", "your", "you", "our", "their", "its", "it", "is", "in", "on", "of", "to", "a", "an",
];

fn truncate_chars(value: &str, max: usize) -> String {
    let cleaned = value.split_whitespace().collect::<Vec<_>>().join(" ");
    if cleaned.chars().count() <= max {
        return cleaned;
    }
    let mut out: String = cleaned.chars().take(max.saturating_sub(1)).collect();
    out.push('…');
    out
}

fn clean_line(line: &str) -> String {
    line.trim().trim_matches('\u{feff}').trim().to_string()
}

fn word_count(value: &str) -> usize {
    value.split_whitespace().count()
}

fn is_numbered_heading(line: &str) -> bool {
    let mut chars = line.chars();
    let first = match chars.next() {
        Some(value) => value,
        None => return false,
    };
    if !first.is_ascii_digit() {
        return false;
    }
    let prefix: String = line.chars().take(10).collect();
    (prefix.contains('.') || prefix.contains(')')) && line.chars().any(|c| c.is_alphabetic())
}

fn is_heading(line: &str) -> bool {
    let line = clean_line(line);
    let chars = line.chars().count();
    if !(3..=90).contains(&chars) {
        return false;
    }
    let words = word_count(&line);
    if words == 0 || words > 12 {
        return false;
    }
    if line.ends_with(',') || line.ends_with(';') {
        return false;
    }
    let upper = line.to_uppercase();
    if upper.starts_with("BAB ") || upper.starts_with("CHAPTER ") || upper.starts_with("BAGIAN ") || upper == "PENDAHULUAN" || upper == "KESIMPULAN" || upper == "ABSTRAK" || upper == "ABSTRACT" {
        return true;
    }
    if is_numbered_heading(&line) {
        return true;
    }
    let letters: Vec<char> = line.chars().filter(|c| c.is_alphabetic()).collect();
    if letters.len() >= 5 {
        let uppercase = letters.iter().filter(|c| c.is_uppercase()).count();
        if uppercase as f64 / letters.len() as f64 >= 0.65 {
            return true;
        }
    }
    line.ends_with(':') && words <= 8
}

fn split_sentences(text: &str) -> Vec<String> {
    let mut sentences = Vec::new();
    let mut current = String::new();
    for ch in text.chars() {
        current.push(ch);
        if matches!(ch, '.' | '!' | '?') {
            let sentence = truncate_chars(&current, 260);
            if sentence.chars().count() >= 25 {
                sentences.push(sentence);
            }
            current.clear();
        }
    }
    let tail = truncate_chars(&current, 260);
    if tail.chars().count() >= 25 {
        sentences.push(tail);
    }
    sentences
}

fn tokens(text: &str) -> Vec<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|token| token.chars().count() >= 4 && !STOPWORDS.contains(token) && !token.chars().all(|c| c.is_ascii_digit()))
        .map(|token| token.to_string())
        .collect()
}

fn top_keywords(text: &str, limit: usize) -> Vec<String> {
    let mut counts: HashMap<String, usize> = HashMap::new();
    for token in tokens(text) {
        *counts.entry(token).or_insert(0) += 1;
    }
    let mut ranked: Vec<(String, usize)> = counts.into_iter().collect();
    ranked.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    ranked.into_iter().take(limit).map(|(word, _)| word).collect()
}

fn sentence_score(sentence: &str, keyword_set: &HashSet<String>, index: usize) -> i64 {
    let hits = tokens(sentence).iter().filter(|token| keyword_set.contains(*token)).count() as i64;
    let length_bonus = if (50..=180).contains(&sentence.chars().count()) { 2 } else { 0 };
    let position_bonus = if index < 3 { 2 } else { 0 };
    hits * 3 + length_bonus + position_bonus
}

fn pick_points(text: &str, global_keywords: &[String], limit: usize) -> Vec<String> {
    let keyword_set: HashSet<String> = global_keywords.iter().cloned().collect();
    let mut scored: Vec<(i64, usize, String)> = split_sentences(text)
        .into_iter()
        .enumerate()
        .map(|(index, sentence)| (sentence_score(&sentence, &keyword_set, index), index, truncate_chars(&sentence, 120)))
        .collect();
    scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    let mut points = Vec::new();
    for (_, _, sentence) in scored {
        if !points.contains(&sentence) {
            points.push(sentence);
        }
        if points.len() >= limit {
            break;
        }
    }
    if points.is_empty() {
        let keywords = top_keywords(text, 4);
        if !keywords.is_empty() {
            points.push(format!("Kata kunci: {}", keywords.join(", ")));
        }
    }
    points
}

fn fallback_sections(text: &str, global_keywords: &[String]) -> Vec<(String, String)> {
    let paragraphs: Vec<String> = text.split("\n\n").map(|part| truncate_chars(part, 4000)).filter(|part| part.chars().count() >= 40).collect();
    if paragraphs.is_empty() {
        return vec![("Isi Dokumen".to_string(), text.to_string())];
    }
    let group_count = paragraphs.len().min(6);
    let per_group = (paragraphs.len() + group_count - 1) / group_count;
    let mut sections = Vec::new();
    for (index, chunk) in paragraphs.chunks(per_group).enumerate() {
        let content = chunk.join("\n\n");
        let keywords = top_keywords(&content, 3);
        let title = if !keywords.is_empty() {
            keywords.join(" / ")
        } else if index == 0 && !global_keywords.is_empty() {
            global_keywords.iter().take(3).cloned().collect::<Vec<_>>().join(" / ")
        } else {
            format!("Bagian {}", index + 1)
        };
        sections.push((truncate_chars(&title, 64), content));
    }
    sections
}

fn split_sections(text: &str, global_keywords: &[String]) -> Vec<(String, String)> {
    let mut sections: Vec<(String, String)> = Vec::new();
    let mut current_title: Option<String> = None;
    let mut current_body = String::new();
    for raw_line in text.lines() {
        let line = clean_line(raw_line);
        if line.is_empty() {
            current_body.push_str("\n\n");
            continue;
        }
        if is_heading(&line) {
            if let Some(title) = current_title.take() {
                if current_body.trim().chars().count() >= 20 {
                    sections.push((title, current_body.trim().to_string()));
                }
            }
            current_title = Some(truncate_chars(line.trim_end_matches(':'), 80));
            current_body.clear();
        } else if current_title.is_some() {
            current_body.push_str(&line);
            current_body.push('\n');
        }
    }
    if let Some(title) = current_title {
        if current_body.trim().chars().count() >= 20 {
            sections.push((title, current_body.trim().to_string()));
        }
    }
    if sections.len() >= 2 {
        sections.truncate(8);
        sections
    } else {
        fallback_sections(text, global_keywords)
    }
}

fn document_title(file_name: &str, text: &str) -> String {
    for raw_line in text.lines() {
        let line = clean_line(raw_line);
        if line.chars().count() >= 3 && line.chars().count() <= 90 && word_count(&line) <= 12 {
            return truncate_chars(&line, 80);
        }
    }
    let fallback = file_name.trim().trim_end_matches(".pdf").trim_end_matches(".PDF").replace(['_', '-'], " ");
    if fallback.trim().is_empty() { "Dokumen PDF".to_string() } else { truncate_chars(&fallback, 80) }
}

fn mermaid_escape(value: &str) -> String {
    truncate_chars(value, 110).replace('"', "'").replace('[', "(").replace(']', ")").replace('{', "(").replace('}', ")")
}

fn build_mermaid(title: &str, sections: &[PdfDiagramSection]) -> String {
    let mut out = String::from("flowchart TD\n");
    out.push_str(&format!("  ROOT[\"{}\"]\n", mermaid_escape(title)));
    for (section_index, section) in sections.iter().enumerate() {
        let section_id = format!("S{}", section_index + 1);
        out.push_str(&format!("  {}[\"{}\"]\n", section_id, mermaid_escape(&section.title)));
        out.push_str(&format!("  ROOT --> {}\n", section_id));
        for (point_index, point) in section.points.iter().enumerate() {
            let point_id = format!("P{}_{}", section_index + 1, point_index + 1);
            out.push_str(&format!("  {}[\"{}\"]\n", point_id, mermaid_escape(point)));
            out.push_str(&format!("  {} --> {}\n", section_id, point_id));
        }
    }
    out
}

pub fn build_pdf_diagram(file_name: &str, text: &str) -> Result<PdfDiagramResult> {
    let cleaned = text.trim();
    if cleaned.chars().count() < 40 {
        return Err(NexoraError::Validation("teks PDF terlalu sedikit untuk dibuat diagram".to_string()));
    }
    let title = document_title(file_name, cleaned);
    let keywords = top_keywords(cleaned, 12);
    let raw_sections = split_sections(cleaned, &keywords);
    let sections: Vec<PdfDiagramSection> = raw_sections
        .into_iter()
        .take(8)
        .map(|(section_title, body)| PdfDiagramSection {
            title: truncate_chars(&section_title, 80),
            points: pick_points(&body, &keywords, 3),
            keywords: top_keywords(&body, 4),
        })
        .filter(|section| !section.points.is_empty())
        .collect();
    if sections.is_empty() {
        return Err(NexoraError::Validation("diagram tidak bisa dibuat dari teks PDF ini".to_string()));
    }
    let summary_points = pick_points(cleaned, &keywords, 3);
    let summary = truncate_chars(&summary_points.join(" "), 520);
    let node_count = 1 + sections.len() + sections.iter().map(|section| section.points.len()).sum::<usize>();
    let mermaid = build_mermaid(&title, &sections);
    Ok(PdfDiagramResult {
        title,
        summary,
        keywords,
        sections,
        mermaid,
        node_count,
        generated_at: Utc::now().to_rfc3339(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_diagram_from_headings() {
        let text = "Laporan Sistem Antrian\n\n1. Pendahuluan\nSistem antrian membantu pengguna mengambil nomor tanpa menunggu lama di lokasi. Aplikasi mencatat nomor antrian dan status panggilan secara real time.\n\n2. Metode\nMetode memakai database lokal untuk menyimpan data antrian. Petugas memanggil nomor berikutnya dari dashboard dan sistem memperbarui status.\n\n3. Kesimpulan\nSistem antrian membuat layanan lebih tertib dan mengurangi waktu tunggu pengguna.";
        let diagram = build_pdf_diagram("laporan.pdf", text).unwrap();
        assert_eq!(diagram.title, "Laporan Sistem Antrian");
        assert!(diagram.sections.len() >= 3);
        assert!(diagram.mermaid.contains("flowchart TD"));
        assert!(diagram.node_count > 4);
    }

    #[test]
    fn builds_fallback_diagram_without_headings() {
        let text = "Dokumen ini membahas keamanan jaringan untuk kantor kecil. Firewall membantu memblokir akses tidak sah dari internet.\n\nPengguna harus memakai password kuat dan autentikasi dua faktor. Pembaruan sistem juga penting untuk menutup celah keamanan.\n\nCadangan data dilakukan setiap minggu agar dokumen penting tetap aman. Pemulihan data diuji secara berkala oleh tim teknis.";
        let diagram = build_pdf_diagram("keamanan.pdf", text).unwrap();
        assert!(!diagram.sections.is_empty());
        assert!(diagram.keywords.iter().any(|word| word == "keamanan" || word == "data" || word == "sistem"));
    }

    #[test]
    fn rejects_too_short_text() {
        assert!(build_pdf_diagram("a.pdf", "pendek").is_err());
    }
}
