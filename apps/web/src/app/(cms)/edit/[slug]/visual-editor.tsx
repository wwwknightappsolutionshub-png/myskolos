'use client';

import { useEffect, useRef, useState } from 'react';

type LayoutBlock = { id?: string; [key: string]: unknown };
type PageLink = { slug: string; title: string };
type PricePlan = {
  id: string;
  name: string;
  currency: string;
  termAmountKobo: number;
  yearAmountKobo: number;
  studentCap: number;
  includedLines: Array<{ text: string; missing: boolean }>;
};

function readPath(source: unknown, path: string): string {
  const value = path.split('.').reduce<unknown>((current, part) => {
    if (!current || typeof current !== 'object') return undefined;
    return (current as Record<string, unknown>)[part];
  }, source);
  return typeof value === 'string' ? value : '';
}

function writePath(source: LayoutBlock, path: string, value: string): LayoutBlock {
  const next = structuredClone(source);
  const parts = path.split('.');
  let current: Record<string, unknown> = next;
  for (const part of parts.slice(0, -1)) {
    const child = current[part];
    if (!child || typeof child !== 'object') return next;
    current = child as Record<string, unknown>;
  }
  current[parts[parts.length - 1]] = value;
  return next;
}

export function VisualEditor({
  pageId,
  slug,
  title,
  layout,
  pages,
  pricePlans,
}: {
  pageId: string;
  slug: string;
  title: string;
  layout: unknown[];
  pages: PageLink[];
  pricePlans: PricePlan[];
}) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const touchedPlans = useRef<Set<string>>(new Set());
  const [blocks, setBlocks] = useState<LayoutBlock[]>(layout as LayoutBlock[]);
  const [plans, setPlans] = useState<PricePlan[]>(pricePlans);
  const [selected, setSelected] = useState<{ blockId: string; field: string; label: string } | null>(null);
  const [draftValue, setDraftValue] = useState('');
  const [planId, setPlanId] = useState<string | null>(null);
  const [status, setStatus] = useState('Click a heading, card, question, button, or price.');
  const [busy, setBusy] = useState(false);
  const activePlan = plans.find((plan) => plan.id === planId) || null;

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    let detach = () => {};
    const bind = () => {
      detach();
      const doc = frame.contentDocument;
      if (!doc) return;
      const onClick = (event: MouseEvent) => {
        const node = (event.target as HTMLElement | null)?.closest('[data-cms-field],[data-cms-plan]') as HTMLElement | null;
        if (!node) return;
        event.preventDefault();
        event.stopPropagation();
        const selectedPlan = node.getAttribute('data-cms-plan') || '';
        if (selectedPlan) {
          doc.querySelectorAll('[data-cms-selected]').forEach((item) => item.removeAttribute('data-cms-selected'));
          node.setAttribute('data-cms-selected', 'true');
          setSelected(null);
          setPlanId(selectedPlan);
          setStatus('Editing this plan. The public price stays as it is until you publish.');
          return;
        }
        const blockId = node.getAttribute('data-cms-block') || '';
        const field = node.getAttribute('data-cms-field') || '';
        const block = blocks.find((row) => row.id === blockId);
        if (!block) return;
        doc.querySelectorAll('[data-cms-selected]').forEach((item) => item.removeAttribute('data-cms-selected'));
        node.setAttribute('data-cms-selected', 'true');
        setPlanId(null);
        setSelected({ blockId, field, label: node.tagName.toLowerCase() });
        setDraftValue(readPath(block, field));
        setStatus('Editing a draft. The public page stays as it is until you publish.');
      };
      doc.addEventListener('click', onClick, true);
      if (!doc.getElementById('cms-edit-style')) {
        const style = doc.createElement('style');
        style.id = 'cms-edit-style';
        style.textContent = '[data-cms-selected]{outline:2px solid #007EA7;outline-offset:3px}';
        doc.head.appendChild(style);
      }
      detach = () => doc.removeEventListener('click', onClick, true);
    };
    frame.addEventListener('load', bind);
    if (frame.contentDocument?.readyState === 'complete') bind();
    return () => {
      frame.removeEventListener('load', bind);
      detach();
    };
  }, [blocks]);

  function updatePlan(patch: Partial<PricePlan>) {
    if (!planId) return;
    touchedPlans.current.add(planId);
    setPlans((current) => current.map((plan) => (plan.id === planId ? { ...plan, ...patch } : plan)));
  }

  async function save(publish: boolean) {
    setBusy(true);
    const next = selected
      ? blocks.map((block) => (block.id === selected.blockId ? writePath(block, selected.field, draftValue) : block))
      : blocks;
    if (selected) setBlocks(next);
    const planIds = [...touchedPlans.current];
    for (const id of planIds) {
      const plan = plans.find((row) => row.id === id);
      if (!plan) continue;
      const planResponse = await fetch('/api/price-plans', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...plan, publish: false }),
      });
      if (!planResponse.ok) {
        setBusy(false);
        setStatus('The plan draft could not be saved.');
        return;
      }
    }
    const response = await fetch('/api/cms-page', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: pageId, layout: next, publish, planIds: publish ? planIds : [] }),
    });
    setBusy(false);
    if (!response.ok) {
      setStatus('Save failed. Sign in to the CMS and try again.');
      return;
    }
    if (publish) touchedPlans.current.clear();
    setStatus(
      publish
        ? 'Published. The page and any prices edited here are now public. This does not start a card charge.'
        : 'Draft saved. The public page and its prices are unchanged.',
    );
    if (publish) frameRef.current?.contentWindow?.location.reload();
  }

  const previewSrc = slug === 'home' ? '/' : `/${slug}`;

  return (
    <div className="visual-editor">
      <aside>
        <p className="eyebrow">Marketing pages</p>
        <label>
          Page
          <select value={slug} onChange={(event) => { window.location.href = `/edit/${event.target.value}`; }}>
            {pages.map((page) => (
              <option key={page.slug} value={page.slug}>
                {page.title}
              </option>
            ))}
          </select>
        </label>
        <h1>{title}</h1>
        <p>{status}</p>
        {selected ? (
          <label>
            {selected.field}
            <textarea value={draftValue} onChange={(event) => setDraftValue(event.target.value)} rows={8} />
          </label>
        ) : null}
        {activePlan ? (
          <>
            <label>
              Term amount (naira)
              <input
                value={String(activePlan.termAmountKobo / 100)}
                onChange={(event) => updatePlan({ termAmountKobo: Math.round(Number(event.target.value || 0) * 100) })}
              />
            </label>
            <label>
              Year amount (naira)
              <input
                value={String(activePlan.yearAmountKobo / 100)}
                onChange={(event) => updatePlan({ yearAmountKobo: Math.round(Number(event.target.value || 0) * 100) })}
              />
            </label>
            <label>
              Student cap
              <input
                value={String(activePlan.studentCap)}
                onChange={(event) => updatePlan({ studentCap: Math.max(0, Math.trunc(Number(event.target.value || 0))) })}
              />
            </label>
            <p>Stored in kobo. Publishing does not start a card charge.</p>
          </>
        ) : null}
        {selected || activePlan ? (
          <div className="editor-actions">
            <button type="button" onClick={() => save(false)} disabled={busy}>
              Save draft
            </button>
            <button type="button" className="publish" onClick={() => save(true)} disabled={busy}>
              Publish
            </button>
          </div>
        ) : null}
        <a href={previewSrc} target="_blank" rel="noreferrer">
          Open the public page
        </a>
      </aside>
      <iframe ref={frameRef} title={`${title} preview`} src={previewSrc} />
      <style>{`
        .visual-editor { display:grid; grid-template-columns: 320px 1fr; min-height:100vh; background:#f4f7fb; color:#00203f; }
        .visual-editor aside { padding:1.25rem; border-right:1px solid #d5deea; display:flex; flex-direction:column; gap:.75rem; }
        .visual-editor h1 { font-size:1.25rem; margin:0; }
        .visual-editor p, .visual-editor label { margin:0; font-size:.9rem; }
        .visual-editor select, .visual-editor textarea, .visual-editor input { width:100%; margin-top:.35rem; font:inherit; padding:.55rem; border:1px solid #c5d0de; border-radius:4px; }
        .editor-actions { display:flex; gap:.5rem; }
        .visual-editor button { font:inherit; padding:.55rem .8rem; border-radius:4px; border:1px solid #00203f; background:#fff; cursor:pointer; }
        .visual-editor button.publish { background:#00203f; color:#fff; }
        .visual-editor iframe { width:100%; height:100vh; border:0; background:#fff; }
        .eyebrow { letter-spacing:.08em; text-transform:uppercase; font-size:.72rem; color:#007ea7; }
      `}</style>
    </div>
  );
}
