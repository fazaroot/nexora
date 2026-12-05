import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, Newspaper, RefreshCw, Save, Search } from 'lucide-react';
import { api } from '../lib/api';
import type { FinancialNewsArticle, FinancialNewsResult } from '../lib/types';
import { formatDateTime, timeAgo } from '../lib/utils';
import { Card, EmptyState, ErrorBox, Field, Loading, SectionTitle, StatusPill, SuccessBox } from '../components/ui';

const categories = [
  { id: 'global', label: 'Global' },
  { id: 'markets', label: 'Pasar' },
  { id: 'crypto', label: 'Crypto' },
  { id: 'macro', label: 'Makro' },
  { id: 'commodities', label: 'Komoditas' },
  { id: 'indonesia', label: 'Indonesia' },
];

const PAGE_SIZE = 5;

export function NewsPage() {
  const [category, setCategory] = useState('global');
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<FinancialNewsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [page, setPage] = useState(0);

  const load = async (nextCategory = category, nextQuery = query) => {
    setLoading(true);
    setError('');
    setSuccess('');
    setPage(0);
    try {
      setResult(await api.financialNews(nextCategory, nextQuery.trim() || undefined, 25));
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  const articles = result?.articles ?? [];
  const pageCount = Math.max(1, Math.ceil(articles.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const visibleArticles = articles.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
  const rangeStart = articles.length ? safePage * PAGE_SIZE + 1 : 0;
  const rangeEnd = Math.min(articles.length, safePage * PAGE_SIZE + PAGE_SIZE);

  useEffect(() => { load('global', ''); }, []);

  const saveArticle = async (article: FinancialNewsArticle) => {
    try {
      await api.saveNote({
        id: null,
        title: article.title,
        body: `${article.title}\n\nSumber: ${article.domain || 'GDELT'}${article.source_country ? ` (${article.source_country})` : ''}\nDilihat GDELT: ${formatDateTime(article.seen_at)}\nURL: ${article.url}`,
        folder: 'Berita Finansial',
        tags: ['berita', 'finansial'],
        pinned: false,
        archived: false,
      });
      setSuccess('Artikel disimpan ke Catatan folder Berita Finansial.');
    } catch (err) {
      setError(String(err));
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle title="Berita Finansial Global" subtitle="Headline finansial dari GDELT DOC 2.0 API gratis tanpa API key. GDELT memberi judul dan metadata, bukan isi artikel penuh; buka sumber untuk membaca detail." action={<button className="btn" disabled={loading} onClick={() => load()}><RefreshCw size={16} /> Refresh</button>} />
        {error && <ErrorBox message={error} />}
        {success && <SuccessBox message={success} />}
        {result?.errors.length ? <ErrorBox message={result.errors.join(' • ')} /> : null}
        <div className="flex flex-wrap gap-2">
          {categories.map((item) => <button key={item.id} className={`btn ${category === item.id ? 'btn-primary' : ''}`} onClick={() => { setCategory(item.id); load(item.id, query); }}>{item.label}</button>)}
        </div>
        <div className="mt-3 grid gap-3 md:grid-cols-[1fr_auto]">
          <Field label="Cari topik"><div className="relative"><Search className="muted absolute left-3 top-3" size={16} /><input className="input pl-9" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Bitcoin ETF, Federal Reserve, rupiah" onKeyDown={(event) => { if (event.key === 'Enter') load(category, query); }} /></div></Field>
          <div className="flex items-end"><button className="btn btn-primary" disabled={loading} onClick={() => load(category, query)}>Cari berita</button></div>
        </div>
        {result && <div className="mt-3 flex flex-wrap gap-2"><StatusPill tone={result.from_cache ? 'warning' : 'success'}>{result.from_cache ? 'Cache GDELT' : 'GDELT live'}</StatusPill><StatusPill tone="muted">{result.articles.length} artikel</StatusPill>{result.articles.length > 0 && <StatusPill tone="muted">Menampilkan {rangeStart}-{rangeEnd}</StatusPill>}<span className="muted text-sm">Sumber: {result.source} • diambil {formatDateTime(result.fetched_at)}</span></div>}
      </Card>

      {loading && !result ? <Card><Loading label="Memuat berita finansial" /></Card> : null}

      <Card>
        <SectionTitle title="Headline terbaru" subtitle="Ditampilkan 5 artikel per halaman. Waktu adalah waktu GDELT melihat artikel, bukan selalu waktu publikasi asli." />
        <div className="space-y-3">
          {visibleArticles.map((article) => (
            <article key={article.url} className="glass-soft overflow-hidden p-3">
              <div className="flex gap-3">
                {article.image_url && <img src={article.image_url} alt="" loading="lazy" className="hidden h-20 w-28 shrink-0 rounded-2xl object-cover sm:block" onError={(event) => { event.currentTarget.style.display = 'none'; }} />}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-2"><Newspaper className="accent mt-1 shrink-0" size={18} /><h3 className="min-w-0 font-extrabold leading-snug">{article.title}</h3></div>
                  <p className="muted mt-2 break-words text-sm [overflow-wrap:anywhere]">{article.domain || 'Sumber tidak diketahui'}{article.source_country ? ` • ${article.source_country}` : ''}{article.language ? ` • ${article.language}` : ''} • {formatDateTime(article.seen_at)} ({timeAgo(article.seen_at)})</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <a className="btn btn-primary" href={article.url} target="_blank" rel="noreferrer"><ExternalLink size={15} /> Buka sumber</a>
                    <button className="btn" onClick={() => saveArticle(article)}><Save size={15} /> Simpan catatan</button>
                  </div>
                </div>
              </div>
            </article>
          ))}
          {result && !result.articles.length && <EmptyState title="Tidak ada headline" body="GDELT tidak mengembalikan artikel untuk kategori atau pencarian ini. Coba kategori Global atau kata kunci lain." />}
          {!result && !loading && <EmptyState title="Berita belum termuat" body="Tekan Refresh untuk mengambil headline finansial global dari GDELT." />}
        </div>
        {articles.length > 0 && <div className="mt-4 flex items-center justify-between gap-3"><button className="btn" disabled={safePage <= 0} onClick={() => setPage(Math.max(0, safePage - 1))}><ChevronLeft size={16} /> Previous</button><span className="muted text-sm font-bold">Halaman {safePage + 1} / {pageCount}</span><button className="btn" disabled={safePage >= pageCount - 1} onClick={() => setPage(Math.min(pageCount - 1, safePage + 1))}>Next <ChevronRight size={16} /></button></div>}
      </Card>
    </div>
  );
}
