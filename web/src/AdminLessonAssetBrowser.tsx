import { useEffect, useState, type FormEvent } from "react";

const API = (import.meta.env.VITE_API_URL || "https://arctester.onrender.com").replace(/\\/+$/, "");

type AssetRecord = {
  id: string;
  assetId: string;
  sceneId: string | null;
  role: string;
  objectKey: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  locale: string | null;
  name: string | null;
  description: string | null;
  tags: string[];
  creator: string | null;
  source: string | null;
  license: string | null;
  licenseUrl: string | null;
  versionLabel: string | null;
  renderer: string | null;
  supportedActions: string[];
  altText: string | null;
  voice: string | null;
  model: string | null;
  lessonVersion: {
    version: number;
    lessonDraft: { id: string; title: string; subject: string; topic: string };
  };
};

type AssetResponse = {
  assets: AssetRecord[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  truncated: boolean;
};

const PAGE_SIZE = 25;

export default function AdminLessonAssetBrowser() {
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("");
  const [renderer, setRenderer] = useState("");
  const [licensedOnly, setLicensedOnly] = useState(false);
  const [filters, setFilters] = useState({ query: "", role: "", renderer: "", licensedOnly: false });
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<AssetResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({
      limit: String(PAGE_SIZE),
      offset: String(page * PAGE_SIZE),
      ...(filters.query ? { query: filters.query } : {}),
      ...(filters.role ? { role: filters.role } : {}),
      ...(filters.renderer ? { renderer: filters.renderer } : {}),
      ...(filters.licensedOnly ? { licensedOnly: "true" } : {}),
    });
    setLoading(true);
    setError("");
    void fetch(API + "/admin/lesson-assets?" + params.toString(), {
      credentials: "include",
      headers: { accept: "application/json" },
    }).then(async response => {
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((body as { error?: string }).error || "Could not load lesson assets.");
      return body as AssetResponse;
    }).then(data => {
      if (active) setResult(data);
    }).catch(reason => {
      if (active) setError((reason as Error).message || "Could not load lesson assets.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [filters, page]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(0);
    setFilters({ query: query.trim(), role, renderer, licensedOnly });
  }

  return <section className="admin-panel lesson-asset-browser" aria-labelledby="lesson-asset-browser-title">
    <div className="admin-panel-head">
      <div><p className="eyebrow">PUBLISHED CONTENT</p><h2 id="lesson-asset-browser-title">Lesson asset library</h2>
        <p className="muted">Search reusable assets from published lesson versions. This view is read-only; published assets remain immutable.</p>
      </div>
      <span className="status status-pending">{result ? result.total + " matches" : "Registry"}</span>
    </div>
    <form className="admin-two-col" onSubmit={applyFilters}>
      <label>Search metadata<input aria-label="Search lesson assets" maxLength={120} value={query} onChange={event => setQuery(event.target.value)} placeholder="Name, description, tags, source, license, voice…"/></label>
      <label>Asset role<select aria-label="Filter asset role" value={role} onChange={event => setRole(event.target.value)}>
        <option value="">All roles</option><option value="SCENE">Scene</option><option value="AUDIO">Audio</option><option value="IMAGE">Image</option><option value="VECTOR">Vector</option><option value="CAPTION">Caption</option><option value="PACKAGE">Package</option>
      </select></label>
      <label>Renderer<select aria-label="Filter asset renderer" value={renderer} onChange={event => setRenderer(event.target.value)}>
        <option value="">All renderers</option><option value="SVG">SVG</option><option value="CSS">CSS</option><option value="IMAGE">Image</option><option value="AUDIO">Audio</option><option value="CAPTION">Caption</option><option value="NATIVE">Native</option>
      </select></label>
      <label className="row wrap"><input aria-label="Only assets with a license" type="checkbox" checked={licensedOnly} onChange={event => setLicensedOnly(event.target.checked)}/> Licensed assets only</label>
      <div className="row wrap">
        <button className="primary" type="submit" disabled={loading}>Search assets</button>
        <button className="button button-secondary" type="button" disabled={loading && !result} onClick={() => { setQuery(""); setRole(""); setRenderer(""); setLicensedOnly(false); setPage(0); setFilters({ query: "", role: "", renderer: "", licensedOnly: false }); }}>Clear filters</button>
      </div>
    </form>
    {error && <div className="admin-alert error" role="alert">{error}</div>}
    {loading && <p className="muted" role="status">Loading published assets…</p>}
    {result && <>
      {result.truncated && <p className="muted" role="status">The registry search reached its 5,000-record scan limit. Narrow the filters for a more complete result.</p>}
      {!result.assets.length && !loading ? <p className="muted">No published assets match these filters.</p> :
        <div className="stack" aria-label="Lesson asset results">
          {result.assets.map(asset => <article className="study-material-admin-card" key={asset.id}>
            <div className="study-material-admin-main">
              <div><strong>{asset.name || asset.assetId}</strong><p className="muted">{asset.lessonVersion.lessonDraft.title} · v{asset.lessonVersion.version} · {asset.role} · {asset.mimeType}</p>
                <small>{asset.description || "No description supplied"}{asset.tags.length ? " · " + asset.tags.join(", ") : ""}</small>
              </div>
              <span className="status status-pending">{asset.license || "License missing"}</span>
            </div>
            <details>
              <summary>Asset details</summary>
              <dl className="lesson-asset-metadata">
                <dt>Asset ID</dt><dd>{asset.assetId}</dd>
                <dt>Lesson</dt><dd>{asset.lessonVersion.lessonDraft.subject} · {asset.lessonVersion.lessonDraft.topic}</dd>
                <dt>Scene</dt><dd>{asset.sceneId || "Not assigned"}</dd>
                <dt>Renderer</dt><dd>{asset.renderer || "Not specified"}</dd>
                <dt>Source / creator</dt><dd>{[asset.source, asset.creator].filter(Boolean).join(" · ") || "Not supplied"}</dd>
                <dt>License URL</dt><dd>{asset.licenseUrl || "Not supplied"}</dd>
                <dt>Accessibility</dt><dd>{asset.altText || "No alternative text"}</dd>
                <dt>Voice / model</dt><dd>{[asset.voice, asset.model].filter(Boolean).join(" · ") || "Not applicable"}</dd>
                <dt>Locale</dt><dd>{asset.locale || "Not specified"}</dd>
                <dt>Size</dt><dd>{asset.sizeBytes.toLocaleString()} bytes</dd>
                <dt>Object key</dt><dd><code>{asset.objectKey}</code></dd>
                <dt>SHA-256</dt><dd><code>{asset.sha256}</code></dd>
              </dl>
            </details>
          </article>)}
        </div>}
      <div className="row wrap" aria-label="Asset result pagination">
        <button className="button button-secondary" type="button" disabled={loading || page === 0} onClick={() => setPage(current => Math.max(0, current - 1))}>Previous</button>
        <span className="muted">Page {page + 1} · {result.total.toLocaleString()} matching assets</span>
        <button className="button button-secondary" type="button" disabled={loading || !result.hasMore} onClick={() => setPage(current => current + 1)}>Next</button>
      </div>
    </>}
  </section>;
}
