'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Alert, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { StoreModal, formatNaira, nairaToKobo } from './store-ui';

type Caps = {
  admin?: boolean;
  storekeeper?: boolean;
  parent?: boolean;
  student?: boolean;
  canRead?: boolean;
  canOps?: boolean;
  canWriteOff?: boolean;
  canAssets?: boolean;
  canApproveCount?: boolean;
  canPriceList?: boolean;
};
type Category = { id: string; kind: string; name: string };
type ItemRow = {
  id: string;
  name: string;
  categoryName: string;
  code: string | null;
  unit: string;
  qty: number;
  reorderQty: number;
  sellingPriceKobo: number | null;
  valueKobo: number;
};
type StoreTab = 'items' | 'counts' | 'reports' | 'assets' | 'reorder' | 'goods' | 'issues';
type StoreMove = {
  id: string;
  itemId?: string;
  kind: string;
  itemName: string;
  sizeLabel?: string;
  qty: number;
  actor?: string;
  createdAt?: string;
  supplier?: string;
  deliveryNote?: string;
  note?: string;
  issuedToType?: string | null;
  issuedToName?: string;
};
type CountRow = { id: string; status: string; createdAt: string; createdBy: string };
type CountLine = {
  id: string;
  itemName: string;
  categoryName: string;
  sizeLabel: string;
  inStock: number;
  physicalQty: number | null;
  difference: number | null;
  lastCountDate: string | null;
  lastCountBy: string | null;
  comment: string;
};
type Asset = {
  id: string;
  tagNumber: string;
  categoryName: string;
  description: string;
  location: string;
  condition: string;
  status: string;
  staffName: string | null;
  departmentLabel: string;
  custodianType: string;
};

const STORE_TABS: StoreTab[] = ['items', 'counts', 'reports', 'assets', 'reorder', 'goods', 'issues'];

function asStoreTab(value?: string): StoreTab {
  return STORE_TABS.includes(value as StoreTab) ? (value as StoreTab) : 'items';
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function daysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatWhen(value?: string): string {
  if (!value) return '—';
  return new Date(value).toLocaleString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function escapePrint(value: string): string {
  return value.replace(/[&<>"']/g, (ch) =>
    ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;',
  );
}

function printIssueNote(m: StoreMove) {
  const w = window.open('', '_blank', 'noopener,noreferrer');
  if (!w) return;
  const issued = escapePrint(m.issuedToName || (m.issuedToType ?? '—'));
  w.document.write(`<!doctype html><html><head><title>Issue note</title>
<style>
  body { font-family: Arial, sans-serif; color: #00203F; padding: 1.5rem; }
  h1 { font-size: 1.15rem; margin: 0 0 0.35rem; }
  p { margin: 0.2rem 0; color: #004E89; }
  table { width: 100%; border-collapse: collapse; margin-top: 1rem; }
  th, td { text-align: left; border-bottom: 1px solid #d7e4ee; padding: 0.45rem 0; }
</style></head><body>
<h1>Store issue note</h1>
<p>Printed ${formatWhen(new Date().toISOString())}</p>
<table>
  <tr><th>Item</th><td>${escapePrint(m.itemName)}${m.sizeLabel && m.sizeLabel !== '—' ? ` · ${escapePrint(m.sizeLabel)}` : ''}</td></tr>
  <tr><th>Quantity</th><td>${Math.abs(m.qty)}</td></tr>
  <tr><th>Issued to</th><td>${issued}</td></tr>
  <tr><th>Recorded by</th><td>${escapePrint(m.actor ?? '—')}</td></tr>
  <tr><th>When</th><td>${escapePrint(formatWhen(m.createdAt))}</td></tr>
  <tr><th>Note</th><td>${escapePrint(m.note || '—')}</td></tr>
</table>
<p>Collector sign: ______________________ &nbsp; Store sign: ______________________</p>
</body></html>`);
  w.document.close();
  w.focus();
  w.print();
}

async function download(path: string, fallback: string) {
  const res = await browserApi(path, { method: 'GET', csrf: false });
  if (!res.ok) throw new Error('Export failed');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fallback;
  a.click();
  URL.revokeObjectURL(url);
}

export function StoreClient({ initialTab }: { initialTab?: string } = {}) {
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const [caps, setCaps] = useState<Caps | null>(null);
  const [parentPriceList, setParentPriceList] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [tab, setTab] = useState<StoreTab>(asStoreTab(initialTab));
  const [items, setItems] = useState<ItemRow[]>([]);
  const [summary, setSummary] = useState({ count: 0, valueKobo: 0 });
  const [q, setQ] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [lowOnly, setLowOnly] = useState(asStoreTab(initialTab) === 'reorder');
  const [addOpen, setAddOpen] = useState(false);
  const [newCat, setNewCat] = useState('');
  const [counts, setCounts] = useState<CountRow[]>([]);
  const [countSheet, setCountSheet] = useState<{ id: string; status: string; lines: CountLine[] } | null>(null);
  const [report, setReport] = useState<{
    from: string;
    to: string;
    stock: { valueKobo: number; linesInStock: number; linesRunningLow: number; lines: Array<{ item: string; categoryName: string; qty: number; avgCostKobo: number; valueKobo: number }> };
    sales: { sold: number; billedKobo: number };
    movements: StoreMove[];
  } | null>(null);
  const [from, setFrom] = useState(asStoreTab(initialTab) === 'goods' || asStoreTab(initialTab) === 'issues' ? daysAgo(90) : todayIso());
  const [to, setTo] = useState(todayIso());
  const [goodsItemId, setGoodsItemId] = useState('');
  const [goodsCreateNew, setGoodsCreateNew] = useState(false);
  const [goodsSizes, setGoodsSizes] = useState<Array<{ id: string; label: string; qty: number }>>([]);
  const [issueItemId, setIssueItemId] = useState('');
  const [issueSizes, setIssueSizes] = useState<Array<{ id: string; label: string; qty: number }>>([]);
  const [issuedTo, setIssuedTo] = useState<'student' | 'staff' | 'department'>('department');
  const [personQ, setPersonQ] = useState('');
  const [personId, setPersonId] = useState('');
  const [people, setPeople] = useState<Array<{ id?: string; accountId?: string; name: string }>>([]);
  const [classes, setClasses] = useState<Array<{ id: string; name: string }>>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [assetQ, setAssetQ] = useState('');
  const [assetCategoryId, setAssetCategoryId] = useState('');
  const [assetStatus, setAssetStatus] = useState('');
  const [assetOpen, setAssetOpen] = useState(false);
  const [custodian, setCustodian] = useState<'none' | 'staff' | 'department'>('none');
  const [staffHits, setStaffHits] = useState<Array<{ accountId: string; name: string }>>([]);
  const [staffId, setStaffId] = useState('');
  const [staffLabel, setStaffLabel] = useState('');
  const [detail, setDetail] = useState<{
    asset: Asset;
    history: Array<{ action: string; detail: string | null; at: string }>;
    disposal: { disposedOn: string; reason: string; note: string | null } | null;
  } | null>(null);
  const [allocType, setAllocType] = useState<'none' | 'staff' | 'department'>('none');
  const [disposeReason, setDisposeReason] = useState('');
  const [disposeOn, setDisposeOn] = useState(todayIso());
  const [priceList, setPriceList] = useState<{ enabled: boolean; items: Array<{ name: string; size: string; sellingPriceKobo: number; available: boolean }> } | null>(null);

  const itemCats = useMemo(() => categories.filter((c) => c.kind === 'item'), [categories]);
  const assetCats = useMemo(() => categories.filter((c) => c.kind === 'asset'), [categories]);
  const familyOnly = Boolean(caps && (caps.parent || caps.student) && !caps.canRead);

  const loadCtx = useCallback(async () => {
    const res = await browserApi('/store/context');
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(body.message ?? 'Not allowed');
    }
    const body = (await res.json()) as { caps: Caps; parentPriceList: boolean; categories: Category[] };
    setCaps(body.caps);
    setParentPriceList(body.parentPriceList);
    setCategories(body.categories ?? []);
    return body.caps;
  }, []);

  const loadItems = useCallback(async (opts?: { lowOnly?: boolean }) => {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (categoryId) params.set('categoryId', categoryId);
    if (opts?.lowOnly ?? lowOnly) params.set('lowOnly', '1');
    const res = await browserApi(`/store/items?${params.toString()}`);
    if (!res.ok) throw new Error('Unable to load items');
    const body = (await res.json()) as { items: ItemRow[]; summary: { count: number; valueKobo: number } };
    setItems(body.items);
    setSummary(body.summary);
  }, [q, categoryId, lowOnly]);

  const loadReport = useCallback(async (range?: { from: string; to: string }) => {
    const start = range?.from ?? from;
    const end = range?.to ?? to;
    const res = await browserApi(`/store/reports?from=${start}&to=${end}`);
    if (res.ok) setReport((await res.json()) as typeof report);
  }, [from, to]);

  async function loadSizes(itemId: string, which: 'goods' | 'issues') {
    if (!itemId) {
      if (which === 'goods') setGoodsSizes([]);
      else setIssueSizes([]);
      return;
    }
    const res = await browserApi(`/store/items/${itemId}`);
    if (!res.ok) return;
    const body = (await res.json()) as { item: { sizes: Array<{ id: string; label: string; qty: number }> } };
    if (which === 'goods') setGoodsSizes(body.item.sizes);
    else setIssueSizes(body.item.sizes);
  }

  async function searchPeople(kind: 'student' | 'staff', query: string) {
    setPersonQ(query);
    setPersonId('');
    if (!query.trim()) {
      setPeople([]);
      return;
    }
    const path = kind === 'student' ? `/store/students?q=${encodeURIComponent(query)}` : `/store/staff?q=${encodeURIComponent(query)}`;
    const res = await browserApi(path);
    if (!res.ok) return;
    const body = (await res.json()) as { students?: Array<{ id: string; name: string }>; staff?: Array<{ accountId: string; name: string }> };
    setPeople(body.students ?? body.staff ?? []);
  }

  async function loadDepartments() {
    const res = await browserApi('/store/departments');
    if (!res.ok) return;
    const body = (await res.json()) as { classes: Array<{ id: string; name: string }>; departments: string[] };
    setClasses(body.classes);
    setDepartments(body.departments);
  }

  useEffect(() => {
    void (async () => {
      try {
        setError(null);
        const next = await loadCtx();
        if (next.canRead) {
          await loadItems();
          const start = asStoreTab(initialTab);
          if (start === 'counts') await openCounts();
          else if (start === 'reports') await loadReport();
          else if (start === 'assets' && next.canAssets) await openAssets();
          else if (start === 'goods' || start === 'issues') {
            setFrom(daysAgo(90));
            await loadReport({ from: daysAgo(90), to: todayIso() });
            if (start === 'issues') await loadDepartments();
          }
        }
        else {
          const list = await browserApi('/store/price-list');
          if (list.ok) setPriceList((await list.json()) as typeof priceList);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to open Store');
      }
    })();
  }, [loadCtx, loadItems]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 2000);
    return () => window.clearTimeout(t);
  }, [toast]);

  async function addItem(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const selling = nairaToKobo(String(fd.get('selling') ?? ''));
    const res = await browserApi('/store/items', {
      method: 'POST',
      body: JSON.stringify({
        name: String(fd.get('name') ?? ''),
        categoryId: String(fd.get('categoryId') ?? ''),
        ...(String(fd.get('code') ?? '').trim() ? { code: String(fd.get('code')) } : {}),
        unit: String(fd.get('unit') ?? 'piece') || 'piece',
        reorderQty: Number(fd.get('reorder') || 0),
        sellingPriceKobo: selling,
        ...(String(fd.get('sizes') ?? '').trim() ? { sizes: String(fd.get('sizes')) } : {}),
        ...(String(fd.get('notes') ?? '').trim() ? { notes: String(fd.get('notes')) } : {}),
      }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? 'Unable to add item');
      return;
    }
    setAddOpen(false);
    setToast('Item added');
    await loadItems();
  }

  async function addCategory(kind: 'item' | 'asset') {
    const name = newCat.trim();
    if (!name) return;
    const res = await browserApi('/store/categories', { method: 'POST', body: JSON.stringify({ kind, name }) });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? 'Unable to add category');
      return;
    }
    setNewCat('');
    await loadCtx();
    setToast('Category added');
  }

  async function togglePriceList() {
    const res = await browserApi('/store/settings', {
      method: 'PATCH',
      body: JSON.stringify({ parentPriceList: !parentPriceList }),
    });
    if (!res.ok) return;
    const body = (await res.json()) as { parentPriceList: boolean };
    setParentPriceList(body.parentPriceList);
  }

  async function openCounts() {
    setTab('counts');
    const res = await browserApi('/store/counts');
    if (res.ok) {
      const body = (await res.json()) as { counts: CountRow[] };
      setCounts(body.counts);
    }
  }

  async function startCount() {
    const resCheck = await browserApi('/store/items');
    if (resCheck.ok) {
      const body = (await resCheck.json()) as { items: ItemRow[] };
      if (body.items.length === 0) {
        setError('Add items to the store');
        return;
      }
    }
    const res = await browserApi('/store/counts', { method: 'POST', body: '{}' });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
      setError(
        body.code === 'STORE_COUNT_EMPTY' ? 'Add items to the store' : (body.message ?? 'Unable to start stock count'),
      );
      return;
    }
    const body = (await res.json()) as { count: { id: string; status: string; lines: CountLine[] } };
    setCountSheet(body.count);
    await openCounts();
  }

  async function saveCountLine(line: CountLine, physical: string, comment: string) {
    if (!countSheet) return;
    const physicalQty = physical.trim() === '' ? null : Number(physical);
    await browserApi(`/store/counts/${countSheet.id}/lines`, {
      method: 'PATCH',
      body: JSON.stringify({
        lines: [{ lineId: line.id, physicalQty, comment }],
      }),
    });
  }

  async function submitCount() {
    if (!countSheet) return;
    const res = await browserApi(`/store/counts/${countSheet.id}/submit`, { method: 'POST', body: '{}' });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? 'Unable to submit');
      return;
    }
    setCountSheet((await res.json() as { count: typeof countSheet }).count);
    setToast('Submitted for approval');
    await openCounts();
  }

  async function approveCount() {
    if (!countSheet) return;
    const res = await browserApi(`/store/counts/${countSheet.id}/approve`, { method: 'POST', body: '{}' });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? 'Unable to approve');
      return;
    }
    setCountSheet(null);
    setToast('Stock count approved');
    await openCounts();
    await loadItems();
  }

  async function openReports() {
    setTab('reports');
    await loadReport();
  }

  async function openReorder() {
    setLowOnly(true);
    setTab('reorder');
    await loadItems({ lowOnly: true });
  }

  async function openGoods() {
    setTab('goods');
    setGoodsCreateNew(false);
    setFrom(daysAgo(90));
    await loadItems();
    await loadReport({ from: daysAgo(90), to: todayIso() });
  }

  async function openIssues() {
    setTab('issues');
    setFrom(daysAgo(90));
    await loadItems();
    await loadDepartments();
    await loadReport({ from: daysAgo(90), to: todayIso() });
  }

  function receivePayload(fd: FormData) {
    const cost = nairaToKobo(String(fd.get('cost') ?? ''));
    return {
      qty: Number(fd.get('qty')),
      ...(cost != null ? { unitCostKobo: cost } : {}),
      ...(String(fd.get('supplier') ?? '').trim() ? { supplier: String(fd.get('supplier')) } : {}),
      ...(String(fd.get('note') ?? '').trim() ? { deliveryNote: String(fd.get('note')) } : {}),
    };
  }

  async function receiveGoods(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const itemId = String(fd.get('itemId') ?? '');
    const sizeId = String(fd.get('sizeId') ?? '');
    const res = await browserApi(`/store/items/${itemId}/receive`, {
      method: 'POST',
      body: JSON.stringify({
        sizeId,
        ...receivePayload(fd),
      }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? 'Unable to receive stock');
      return;
    }
    setToast('Stock received');
    (e.currentTarget as HTMLFormElement).reset();
    setGoodsItemId('');
    setGoodsSizes([]);
    await loadItems();
    await loadReport({ from: daysAgo(90), to: todayIso() });
  }

  async function createAndReceiveGoods(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const selling = nairaToKobo(String(fd.get('selling') ?? ''));
    const created = await browserApi('/store/items', {
      method: 'POST',
      body: JSON.stringify({
        name: String(fd.get('name') ?? ''),
        categoryId: String(fd.get('categoryId') ?? ''),
        ...(String(fd.get('code') ?? '').trim() ? { code: String(fd.get('code')) } : {}),
        unit: String(fd.get('unit') ?? 'piece') || 'piece',
        reorderQty: Number(fd.get('reorder') || 0),
        sellingPriceKobo: selling,
        ...(String(fd.get('sizes') ?? '').trim() ? { sizes: String(fd.get('sizes')) } : {}),
        ...(String(fd.get('notes') ?? '').trim() ? { notes: String(fd.get('notes')) } : {}),
      }),
    });
    if (!created.ok) {
      const body = (await created.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? 'Unable to add item');
      return;
    }
    const body = (await created.json()) as { item: { id: string; sizes: Array<{ id: string }> } };
    const itemId = body.item.id;
    const sizeId = body.item.sizes[0]?.id ?? '';
    if (!sizeId) {
      setError('Item was added, but it has no size to receive against');
      setGoodsCreateNew(false);
      await loadItems();
      return;
    }
    const res = await browserApi(`/store/items/${itemId}/receive`, {
      method: 'POST',
      body: JSON.stringify({
        sizeId,
        ...receivePayload(fd),
      }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { message?: string };
      setError(err.message ?? 'Item was added, but stock could not be received');
      setGoodsCreateNew(false);
      await loadItems();
      return;
    }
    setToast('Item added and stock received');
    setGoodsCreateNew(false);
    setGoodsItemId(itemId);
    await loadItems();
    await loadSizes(itemId, 'goods');
    await loadReport({ from: daysAgo(90), to: todayIso() });
  }

  async function issueStock(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const itemId = String(fd.get('itemId') ?? '');
    const res = await browserApi(`/store/items/${itemId}/issue`, {
      method: 'POST',
      body: JSON.stringify({
        sizeId: String(fd.get('sizeId') ?? ''),
        qty: Number(fd.get('qty')),
        issuedTo,
        ...(issuedTo === 'student' ? { studentId: personId } : {}),
        ...(issuedTo === 'staff' ? { staffAccountId: personId } : {}),
        ...(issuedTo === 'department' && String(fd.get('classGroupId') ?? '')
          ? { classGroupId: String(fd.get('classGroupId')) }
          : {}),
        ...(issuedTo === 'department' && String(fd.get('departmentLabel') ?? '')
          ? { departmentLabel: String(fd.get('departmentLabel')) }
          : {}),
        ...(String(fd.get('note') ?? '').trim() ? { note: String(fd.get('note')) } : {}),
      }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? 'Unable to issue stock');
      return;
    }
    setToast('Issued');
    (e.currentTarget as HTMLFormElement).reset();
    setIssueItemId('');
    setIssueSizes([]);
    setPersonId('');
    setPersonQ('');
    setPeople([]);
    await loadItems();
    await loadReport({ from: daysAgo(90), to: todayIso() });
  }

  async function openAssets(next?: { q?: string; categoryId?: string; status?: string }) {
    setTab('assets');
    const q = next?.q ?? assetQ;
    const categoryIdNext = next?.categoryId ?? assetCategoryId;
    const statusNext = next?.status ?? assetStatus;
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (categoryIdNext) params.set('categoryId', categoryIdNext);
    if (statusNext) params.set('status', statusNext);
    const qs = params.toString();
    const res = await browserApi(qs ? `/store/assets?${qs}` : '/store/assets');
    if (!res.ok) {
      setError('Assets are for school admin only');
      return;
    }
    const body = (await res.json()) as { assets: Asset[] };
    setAssets(body.assets);
  }

  async function addAsset(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const cost = nairaToKobo(String(fd.get('cost') ?? ''));
    const bought = String(fd.get('boughtOn') ?? '');
    const res = await browserApi('/store/assets', {
      method: 'POST',
      body: JSON.stringify({
        tagNumber: String(fd.get('tag') ?? ''),
        categoryId: String(fd.get('categoryId') ?? ''),
        description: String(fd.get('description') ?? ''),
        location: String(fd.get('location') ?? ''),
        custodianType: custodian,
        ...(custodian === 'staff' ? { staffAccountId: staffId } : {}),
        ...(custodian === 'department' ? { departmentLabel: String(fd.get('department') ?? '') } : {}),
        condition: String(fd.get('condition') ?? 'good'),
        status: String(fd.get('status') ?? 'in_use'),
        ...(bought ? { boughtOn: bought } : {}),
        ...(cost != null ? { costKobo: cost } : {}),
        ...(String(fd.get('serial') ?? '').trim() ? { serialNumber: String(fd.get('serial')) } : {}),
        ...(String(fd.get('supplier') ?? '').trim() ? { supplier: String(fd.get('supplier')) } : {}),
      }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? 'Unable to add asset');
      return;
    }
    setAssetOpen(false);
    setToast('Asset added');
    await openAssets();
  }

  async function openAssetDetail(id: string) {
    setError(null);
    const res = await browserApi(`/store/assets/${id}`, { method: 'GET', csrf: false });
    if (!res.ok) {
      setError('Unable to load asset history');
      return;
    }
    const body = (await res.json()) as {
      asset: Asset;
      history: Array<{ action: string; detail: string | null; at: string }>;
      disposal: { disposedOn: string; reason: string; note: string | null } | null;
    };
    setDetail(body);
    setAllocType((body.asset.custodianType as 'none' | 'staff' | 'department') || 'none');
  }

  async function allocateDetail(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!detail) return;
    const fd = new FormData(e.currentTarget);
    const res = await browserApi(`/store/assets/${detail.asset.id}/allocate`, {
      method: 'POST',
      body: JSON.stringify({
        custodianType: allocType,
        ...(allocType === 'staff' ? { staffAccountId: staffId } : {}),
        ...(allocType === 'department' ? { departmentLabel: String(fd.get('department') ?? '') } : {}),
        ...(String(fd.get('location') ?? '').trim() ? { location: String(fd.get('location')) } : {}),
      }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? 'Unable to allocate');
      return;
    }
    setToast('Allocation saved');
    await openAssetDetail(detail.asset.id);
    await openAssets();
  }

  async function disposeDetail(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!detail) return;
    const res = await browserApi(`/store/assets/${detail.asset.id}/dispose`, {
      method: 'POST',
      body: JSON.stringify({ reason: disposeReason, disposedOn: disposeOn }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? 'Unable to dispose');
      return;
    }
    setToast('Asset disposed (record kept)');
    setDisposeReason('');
    await openAssetDetail(detail.asset.id);
    await openAssets();
  }

  if (familyOnly) {
    return (
      <div className="ms-desk">
        {error ? <Alert tone="error">{error}</Alert> : null}
        <section className="ms-desk-panel">
          <h2>Price list</h2>
          <p className="ms-led-meta">Available or out of stock. You cannot order from here.</p>
          {!priceList?.enabled ? (
            <p>The school has not published a store price list.</p>
          ) : (priceList.items ?? []).length === 0 ? (
            <p>No priced items.</p>
          ) : (
            <ul className="ms-child-price">
              {priceList.items.map((row, i) => (
                <li key={`${row.name}-${i}`}>
                  <div>
                    <strong>{row.name}</strong>
                    <span>{row.size && row.size !== '—' ? `Size ${row.size}` : 'One size'}</span>
                  </div>
                  <p>{formatNaira(row.sellingPriceKobo)}</p>
                  <span
                    className={`ms-child-pill ${row.available ? 'ms-child-pill--ok' : 'ms-child-pill--warn'}`}
                  >
                    {row.available ? 'Available' : 'Out of stock'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="ms-desk">
      {toast ? (
        <div className="ms-transport-toast-full" role="status">
          {toast}
        </div>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="ms-store-pills ms-perf-pills" role="tablist">
        <button type="button" className={tab === 'items' ? 'ms-perf-pill ms-perf-pill--on' : 'ms-perf-pill'} onClick={() => { setLowOnly(false); setTab('items'); void loadItems({ lowOnly: false }); }}>
          Items
        </button>
        <button type="button" className={tab === 'counts' ? 'ms-perf-pill ms-perf-pill--on' : 'ms-perf-pill'} onClick={() => void openCounts()}>
          Stock Counts
        </button>
        <button type="button" className={tab === 'reports' ? 'ms-perf-pill ms-perf-pill--on' : 'ms-perf-pill'} onClick={() => void openReports()}>
          Reports
        </button>
        <button type="button" className={tab === 'reorder' ? 'ms-perf-pill ms-perf-pill--on' : 'ms-perf-pill'} onClick={() => void openReorder()}>
          Reorder board
        </button>
        {caps?.canOps ? (
          <>
            <button type="button" className={tab === 'goods' ? 'ms-perf-pill ms-perf-pill--on' : 'ms-perf-pill'} onClick={() => void openGoods()}>
              Goods in
            </button>
            <button type="button" className={tab === 'issues' ? 'ms-perf-pill ms-perf-pill--on' : 'ms-perf-pill'} onClick={() => void openIssues()}>
              Issue notes
            </button>
          </>
        ) : null}
        {caps?.canAssets ? (
          <button type="button" className={tab === 'assets' ? 'ms-perf-pill ms-perf-pill--on' : 'ms-perf-pill'} onClick={() => void openAssets()}>
            Assets
          </button>
        ) : null}
      </div>

      {tab === 'items' ? (
        <>
          <div className="ms-transport-alertrow">
            <p className="ms-led-meta">{summary.count} item · stock worth {formatNaira(summary.valueKobo)} at cost</p>
            {caps?.canOps ? (
              <button type="button" className="ms-led-primary" onClick={() => setAddOpen(true)}>
                + Add item
              </button>
            ) : null}
          </div>
          <section className="ms-desk-panel">
            <form
              className="ms-store-search"
              onSubmit={(e) => {
                e.preventDefault();
                void loadItems();
              }}
            >
              <label className="ms-field">
                <span className="ms-label">Find an item</span>
                <input className="ms-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or code" />
              </label>
              <button type="submit" className="ms-led-secondary">
                Search
              </button>
              <label className="ms-field">
                <span className="ms-label">Category</span>
                <select className="ms-input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                  <option value="">All categories</option>
                  {itemCats.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className={lowOnly ? 'ms-led-primary' : 'ms-led-secondary'} onClick={() => setLowOnly((v) => !v)}>
                Running low only
              </button>
            </form>
            <div className="ms-store-catrow">
              <input className="ms-input" value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="New category name" />
              <button type="button" className="ms-led-secondary" onClick={() => void addCategory('item')}>
                Add category
              </button>
            </div>
          </section>
          <section className="ms-desk-panel">
            <label className="ms-perf-switch-row">
              <span>
                Show parents the price list
                <small>Parents see items with a selling price, by size, as available or out of stock, never how many. They cannot order.</small>
              </span>
              <button type="button" role="switch" aria-checked={parentPriceList} className={`ms-perf-switch${parentPriceList ? ' is-on' : ''}`} onClick={() => void togglePriceList()}>
                <span className="ms-perf-switch-knob" />
              </button>
            </label>
          </section>
          <section className="ms-desk-panel">
            <div className="ms-table-wrap">
              <table className="ms-hostel-table ms-store-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Category</th>
                    <th>In stock</th>
                    <th>Reorder at</th>
                    <th>Price</th>
                    <th>Value</th>
                  </tr>
                </thead>
                <tbody>
                  {items.length === 0 ? (
                    <tr>
                      <td colSpan={6}>No items yet. Add an item to start.</td>
                    </tr>
                  ) : (
                    items.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <Link className="ms-transport-link" href={`/app/facilities/store/items/${row.id}`}>
                            {row.name}
                            {row.code ? <span className="ms-led-meta"> {row.code}</span> : null}
                          </Link>
                        </td>
                        <td>{row.categoryName}</td>
                        <td>
                          {row.qty} {row.unit}
                        </td>
                        <td>{row.reorderQty || '—'}</td>
                        <td>{formatNaira(row.sellingPriceKobo)}</td>
                        <td>{formatNaira(row.valueKobo)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}

      {tab === 'counts' ? (
        <>
        <section className="ms-desk-panel">
          <div className="ms-transport-alertrow">
            <p className="ms-led-meta">Count what is on the shelves. Differences are applied only when the count is approved.</p>
            {caps?.canOps ? (
              <button type="button" className="ms-led-primary" onClick={() => void startCount()}>
                Start a stock count
              </button>
            ) : null}
          </div>
        </section>
        <section className="ms-desk-panel">
          {counts.length === 0 ? (
            <p>No stock counts yet. Count the store at the end of each term, or whenever the numbers look wrong.</p>
          ) : (
            <div className="ms-table-wrap">
              <table className="ms-hostel-table ms-store-table">
                <thead>
                  <tr>
                    <th>Status</th>
                    <th>Started</th>
                    <th>Started by</th>
                    <th>Open</th>
                  </tr>
                </thead>
                <tbody>
                  {counts.map((c) => (
                    <tr key={c.id}>
                      <td style={{ textTransform: 'capitalize' }}>{c.status.replace('_', ' ')}</td>
                      <td>
                        {new Date(c.createdAt).toLocaleString('en-GB', {
                          day: '2-digit',
                          month: '2-digit',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td>{c.createdBy}</td>
                      <td>
                        <button
                          type="button"
                          className="ms-transport-link"
                          onClick={() =>
                            void browserApi(`/store/counts/${c.id}`).then(async (r) =>
                              setCountSheet(((await r.json()) as { count: typeof countSheet }).count),
                            )
                          }
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        </>
      ) : null}

      {tab === 'reports' && report ? (
        <>
          <div className="ms-transport-alertrow">
            <h2 style={{ margin: 0 }}>Store reports</h2>
            <button type="button" className="ms-led-secondary" onClick={() => void download('/store/export/stock', 'store-stock.xls')}>
              Export
            </button>
          </div>
          <section className="ms-desk-panel">
            <h3>Stock on hand</h3>
            <div className="ms-store-kpis ms-store-kpis--3">
              <div className="ms-store-kpi">
                <strong>{formatNaira(report.stock.valueKobo)}</strong>
                <span>Stock value at cost</span>
              </div>
              <div className="ms-store-kpi">
                <strong>{report.stock.linesInStock}</strong>
                <span>Lines in stock</span>
              </div>
              <div className="ms-store-kpi">
                <strong>{report.stock.linesRunningLow}</strong>
                <span>Lines running low</span>
              </div>
            </div>
          </section>
          <section className="ms-desk-panel">
            <div className="ms-table-wrap">
              <table className="ms-hostel-table ms-store-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Category</th>
                    <th>In stock</th>
                    <th>Average cost</th>
                    <th>Value</th>
                  </tr>
                </thead>
                <tbody>
                  {report.stock.lines.length === 0 ? (
                    <tr>
                      <td colSpan={5}>No stock lines yet.</td>
                    </tr>
                  ) : (
                    report.stock.lines.map((l, i) => (
                      <tr key={`${l.item}-${i}`}>
                        <td>{l.item}</td>
                        <td>{l.categoryName}</td>
                        <td>{l.qty}</td>
                        <td>{l.avgCostKobo ? formatNaira(l.avgCostKobo) : '—'}</td>
                        <td>{formatNaira(l.valueKobo)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
          <section className="ms-desk-panel">
            <h3>Sales and movements</h3>
            <form
              className="ms-store-search ms-store-search--dates"
              onSubmit={(e) => {
                e.preventDefault();
                void openReports();
              }}
            >
              <label className="ms-field">
                <span className="ms-label">From</span>
                <input className="ms-input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              </label>
              <label className="ms-field">
                <span className="ms-label">To</span>
                <input className="ms-input" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
              </label>
              <button type="submit" className="ms-led-secondary">
                Show
              </button>
              <button type="button" className="ms-led-secondary" onClick={() => void download(`/store/export/movements?from=${from}&to=${to}`, 'store-movements.xls')}>
                Export
              </button>
            </form>
          </section>
          <section className="ms-desk-panel">
            <p className="ms-led-meta">
              Sales · {report.sales.sold} sold · {formatNaira(report.sales.billedKobo)} billed · Movements · {report.movements.length}
            </p>
            <div className="ms-table-wrap">
              <table className="ms-hostel-table ms-store-table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Kind</th>
                    <th>Item</th>
                    <th>Qty</th>
                    <th>By</th>
                  </tr>
                </thead>
                <tbody>
                  {report.movements.length === 0 ? (
                    <tr>
                      <td colSpan={5}>Nothing moved in this period.</td>
                    </tr>
                  ) : (
                    report.movements.map((m) => (
                      <tr key={m.id}>
                        <td>
                          {m.createdAt
                            ? new Date(m.createdAt).toLocaleString('en-GB', {
                                day: '2-digit',
                                month: '2-digit',
                                year: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : '—'}
                        </td>
                        <td style={{ textTransform: 'capitalize' }}>{m.kind.replace('_', ' ')}</td>
                        <td>
                          {m.itemName}
                          {m.sizeLabel && m.sizeLabel !== '—' ? ` · ${m.sizeLabel}` : ''}
                        </td>
                        <td>{m.qty}</td>
                        <td>{m.actor ?? '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}

      {tab === 'reorder' ? (
        <section className="ms-desk-panel">
          <p className="ms-led-meta">Items at or below the reorder point. Open an item to receive stock.</p>
          {items.filter((row) => row.reorderQty > 0 && row.qty <= row.reorderQty).length === 0 ? (
            <p>Nothing is running low.</p>
          ) : (
            <div className="ms-table-wrap">
              <table className="ms-hostel-table ms-store-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>In stock</th>
                    <th>Reorder at</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {items
                    .filter((row) => row.reorderQty > 0 && row.qty <= row.reorderQty)
                    .map((row) => (
                      <tr key={row.id}>
                        <td>
                          <Link href={`/app/facilities/store/items/${row.id}`}>{row.name}</Link>
                        </td>
                        <td>{row.qty}</td>
                        <td>{row.reorderQty}</td>
                        <td>
                          <Link href={`/app/facilities/store/items/${row.id}`}>Receive</Link>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {tab === 'goods' ? (
        <>
          {caps?.canOps ? (
            <section className="ms-desk-panel">
              <div className="ms-desk-panel-head">
                <h2>Record a delivery</h2>
              </div>
              <form className="ms-hostel-stack" onSubmit={(e) => void receiveGoods(e)}>
                <div className="ms-store-itempick">
                  <label className="ms-field">
                    <span className="ms-label">Item</span>
                    <select
                      className="ms-input"
                      name="itemId"
                      required
                      value={goodsItemId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setGoodsItemId(id);
                        void loadSizes(id, 'goods');
                      }}
                    >
                      <option value="">Choose an item</option>
                      {items.map((row) => (
                        <option key={row.id} value={row.id}>
                          {row.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="ms-led-secondary"
                    onClick={() => setGoodsCreateNew(true)}
                  >
                    + Create new
                  </button>
                </div>
                <label className="ms-field">
                  <span className="ms-label">Size</span>
                  <select className="ms-input" name="sizeId" required key={goodsItemId}>
                    {goodsSizes.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label} ({s.qty} in stock)
                      </option>
                    ))}
                  </select>
                </label>
                <div className="ms-hostel-datetime">
                  <TextField id="goods-qty" name="qty" label="Quantity" type="number" min={1} required />
                  <TextField id="goods-cost" name="cost" label="Unit cost (naira, optional)" />
                </div>
                <div className="ms-hostel-datetime">
                  <TextField id="goods-supplier" name="supplier" label="Supplier" />
                  <TextField id="goods-note" name="note" label="Delivery note number" />
                </div>
                <button type="submit" className="ms-led-primary">
                  Receive stock
                </button>
              </form>
            </section>
          ) : null}
          <section className="ms-desk-panel">
            <div className="ms-desk-panel-head">
              <h2>Recent goods in</h2>
            </div>
            {(report?.movements ?? []).filter((m) => m.kind === 'receive').length === 0 ? (
              <p>No deliveries in this date range.</p>
            ) : (
              <div className="ms-table-wrap">
                <table className="ms-hostel-table ms-store-table">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Item</th>
                      <th>Qty</th>
                      <th>Supplier</th>
                      <th>Delivery note</th>
                      <th>By</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(report?.movements ?? [])
                      .filter((m) => m.kind === 'receive')
                      .map((m) => (
                        <tr key={m.id}>
                          <td>{formatWhen(m.createdAt)}</td>
                          <td>
                            {m.itemName}
                            {m.sizeLabel && m.sizeLabel !== '—' ? ` · ${m.sizeLabel}` : ''}
                          </td>
                          <td>{Math.abs(m.qty)}</td>
                          <td>{m.supplier || '—'}</td>
                          <td>{m.deliveryNote || '—'}</td>
                          <td>{m.actor ?? '—'}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}

      {tab === 'issues' ? (
        <>
          {caps?.canOps ? (
            <section className="ms-desk-panel">
              <div className="ms-desk-panel-head">
                <h2>Issue stock</h2>
              </div>
              <form className="ms-hostel-stack" onSubmit={(e) => void issueStock(e)}>
                <label className="ms-field">
                  <span className="ms-label">Item</span>
                  <select
                    className="ms-input"
                    name="itemId"
                    required
                    value={issueItemId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setIssueItemId(id);
                      void loadSizes(id, 'issues');
                    }}
                  >
                    <option value="">Choose an item</option>
                    {items.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="ms-field">
                  <span className="ms-label">Size</span>
                  <select className="ms-input" name="sizeId" required key={issueItemId}>
                    {issueSizes.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label} ({s.qty} in stock)
                      </option>
                    ))}
                  </select>
                </label>
                <TextField id="issue-qty" name="qty" label="Quantity" type="number" required />
                <div className="ms-perf-pills">
                  {(['student', 'staff', 'department'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      className={issuedTo === k ? 'ms-perf-pill ms-perf-pill--on' : 'ms-perf-pill'}
                      onClick={() => {
                        setIssuedTo(k);
                        setPersonId('');
                        setPersonQ('');
                        setPeople([]);
                      }}
                    >
                      {k === 'student' ? 'Student' : k === 'staff' ? 'Staff' : 'Class / department'}
                    </button>
                  ))}
                </div>
                {issuedTo !== 'department' ? (
                  <div className="ms-store-suggest">
                    <TextField
                      id="issue-person"
                      label={issuedTo === 'student' ? 'Student' : 'Staff member'}
                      value={personQ}
                      onChange={(e) => void searchPeople(issuedTo, e.target.value)}
                    />
                    {people.length > 0 ? (
                      <ul>
                        {people.map((p) => {
                          const id = p.id ?? p.accountId ?? '';
                          return (
                            <li key={id}>
                              <button
                                type="button"
                                onClick={() => {
                                  setPersonId(id);
                                  setPersonQ(p.name);
                                  setPeople([]);
                                }}
                              >
                                {p.name}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    ) : null}
                  </div>
                ) : (
                  <>
                    <label className="ms-field">
                      <span className="ms-label">Class (optional)</span>
                      <select className="ms-input" name="classGroupId" defaultValue="">
                        <option value="">None</option>
                        {classes.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <TextField id="issue-dept" name="departmentLabel" label="Or department name" />
                  </>
                )}
                <TextField id="issue-note" name="note" label="Note (optional)" />
                <button type="submit" className="ms-led-primary">
                  Issue
                </button>
              </form>
            </section>
          ) : null}
          <section className="ms-desk-panel">
            <div className="ms-desk-panel-head">
              <h2>Issue notes</h2>
            </div>
            {(report?.movements ?? []).filter((m) => m.kind === 'issue').length === 0 ? (
              <p>No issues in this date range.</p>
            ) : (
              <div className="ms-table-wrap">
                <table className="ms-hostel-table ms-store-table">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Item</th>
                      <th>Qty</th>
                      <th>Issued to</th>
                      <th>By</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {(report?.movements ?? [])
                      .filter((m) => m.kind === 'issue')
                      .map((m) => (
                        <tr key={m.id}>
                          <td>{formatWhen(m.createdAt)}</td>
                          <td>
                            {m.itemName}
                            {m.sizeLabel && m.sizeLabel !== '—' ? ` · ${m.sizeLabel}` : ''}
                          </td>
                          <td>{Math.abs(m.qty)}</td>
                          <td>{m.issuedToName || m.issuedToType || '—'}</td>
                          <td>{m.actor ?? '—'}</td>
                          <td>
                            <button type="button" className="ms-led-secondary" onClick={() => printIssueNote(m)}>
                              Print
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}

      {tab === 'assets' ? (
        <>
          <div className="ms-transport-alertrow">
            <p className="ms-led-meta">The school’s equipment and furniture: where each item is, who has it and what state it is in.</p>
            <div className="ms-store-actions">
              <button type="button" className="ms-led-secondary" onClick={() => void download('/store/export/assets', 'store-assets.xls')}>
                Export
              </button>
              <button type="button" className="ms-led-primary" onClick={() => setAssetOpen(true)}>
                + Add asset
              </button>
            </div>
          </div>
          <section className="ms-desk-panel">
            <form
              className="ms-store-search ms-store-search--assets"
              onSubmit={(e) => {
                e.preventDefault();
                void openAssets();
              }}
            >
              <label className="ms-field">
                <span className="ms-label">Find an asset</span>
                <input
                  className="ms-input"
                  value={assetQ}
                  onChange={(e) => setAssetQ(e.target.value)}
                  placeholder="Tag, name, place or serial number"
                />
              </label>
              <button type="submit" className="ms-led-secondary">
                Search
              </button>
              <label className="ms-field">
                <span className="ms-label">Category</span>
                <select
                  className="ms-input"
                  value={assetCategoryId}
                  onChange={(e) => {
                    const value = e.target.value;
                    setAssetCategoryId(value);
                    void openAssets({ categoryId: value });
                  }}
                >
                  <option value="">All categories</option>
                  {assetCats.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ms-field">
                <span className="ms-label">Status</span>
                <select
                  className="ms-input"
                  value={assetStatus}
                  onChange={(e) => {
                    const value = e.target.value;
                    setAssetStatus(value);
                    void openAssets({ status: value });
                  }}
                >
                  <option value="">Everything not disposed</option>
                  <option value="in_use">In use</option>
                  <option value="in_store">In store</option>
                  <option value="under_repair">Under repair</option>
                  <option value="disposed">Disposed (history kept)</option>
                </select>
              </label>
            </form>
          </section>
          <section className="ms-desk-panel">
            {assets.length === 0 ? (
              <p>
                The register is empty. Add the school’s computers, projectors, furniture and equipment, one tag number each.
              </p>
            ) : (
              <div className="ms-table-wrap">
                <table className="ms-hostel-table ms-store-table">
                  <thead>
                    <tr>
                      <th>Tag</th>
                      <th>What it is</th>
                      <th>Category</th>
                      <th>Where</th>
                      <th>Who</th>
                      <th>Status</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {assets.map((a) => (
                      <tr key={a.id}>
                        <td>{a.tagNumber}</td>
                        <td>{a.description}</td>
                        <td>{a.categoryName}</td>
                        <td>{a.location || '—'}</td>
                        <td>
                          {a.custodianType === 'staff' ? a.staffName : a.custodianType === 'department' ? a.departmentLabel : 'No one'}
                        </td>
                        <td>{a.status.replace('_', ' ')}</td>
                        <td>
                          <button type="button" className="ms-led-secondary" onClick={() => void openAssetDetail(a.id)}>
                            History
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}

      {goodsCreateNew ? (
        <StoreModal title="Create item and receive" onClose={() => setGoodsCreateNew(false)}>
          <form className="ms-hostel-stack" onSubmit={(e) => void createAndReceiveGoods(e)}>
            <TextField id="goods-new-name" name="name" label="Name" placeholder="e.g. School blazer" required />
            <div className="ms-hostel-datetime">
              <label className="ms-field">
                <span className="ms-label">Category</span>
                <select className="ms-input" name="categoryId" required defaultValue={itemCats[0]?.id ?? ''}>
                  {itemCats.length === 0 ? (
                    <option value="" disabled>
                      Add a category on Items first
                    </option>
                  ) : (
                    itemCats.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))
                  )}
                </select>
              </label>
              <TextField id="goods-new-code" name="code" label="Code (optional)" placeholder="e.g. BLZ" />
            </div>
            <div className="ms-hostel-datetime">
              <TextField id="goods-new-unit" name="unit" label="Counted in" placeholder="piece" defaultValue="piece" />
              <TextField id="goods-new-reorder" name="reorder" label="Reorder when down to" type="number" defaultValue="0" />
            </div>
            <TextField
              id="goods-new-selling"
              name="selling"
              label="Selling price in naira (optional)"
              placeholder="Leave empty if it is not sold to students"
            />
            <label className="ms-field">
              <span className="ms-label">Sizes (optional)</span>
              <input className="ms-input" name="sizes" placeholder="e.g. Size 8, Size 10, Size 12" />
              <small className="ms-led-meta">This delivery is added to the first size. Separate extra sizes with commas.</small>
            </label>
            <TextField id="goods-new-notes" name="notes" label="Notes (optional)" />
            <div className="ms-hostel-datetime">
              <TextField id="goods-new-qty" name="qty" label="Quantity" type="number" min={1} required />
              <TextField id="goods-new-cost" name="cost" label="Unit cost (naira, optional)" />
            </div>
            <div className="ms-hostel-datetime">
              <TextField id="goods-new-supplier" name="supplier" label="Supplier" />
              <TextField id="goods-new-note" name="note" label="Delivery note number" />
            </div>
            <div className="ms-led-modal-actions">
              <button type="button" className="ms-led-secondary" onClick={() => setGoodsCreateNew(false)}>
                Cancel
              </button>
              <button type="submit" className="ms-led-primary">
                Create item and receive
              </button>
            </div>
          </form>
        </StoreModal>
      ) : null}

      {addOpen ? (
        <StoreModal title="Add an item" onClose={() => setAddOpen(false)}>
          <form className="ms-hostel-stack" onSubmit={(e) => void addItem(e)}>
            <TextField id="store-name" name="name" label="Name" placeholder="e.g. School blazer" required />
            <div className="ms-hostel-datetime">
              <label className="ms-field">
                <span className="ms-label">Category</span>
                <select className="ms-input" name="categoryId" required defaultValue="">
                  <option value="" disabled>
                    Select One
                  </option>
                  {itemCats.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <TextField id="store-code" name="code" label="Code (optional)" placeholder="e.g. BLZ" />
            </div>
            <div className="ms-hostel-datetime">
              <TextField id="store-unit" name="unit" label="Counted in" placeholder="piece" defaultValue="piece" />
              <TextField id="store-reorder" name="reorder" label="Reorder when down to" type="number" defaultValue="0" />
            </div>
            <TextField id="store-selling" name="selling" label="Selling price in naira (optional)" placeholder="Leave empty if it is not sold to students" />
            <label className="ms-field">
              <span className="ms-label">Sizes (optional)</span>
              <input className="ms-input" name="sizes" placeholder="e.g. Size 8, Size 10, Size 12" />
              <small className="ms-led-meta">Separate sizes with commas. Stock is kept for each size.</small>
            </label>
            <TextField id="store-notes" name="notes" label="Notes (optional)" />
            <div className="ms-led-modal-actions">
              <button type="button" className="ms-led-secondary" onClick={() => setAddOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="ms-led-primary">
                Add item
              </button>
            </div>
          </form>
        </StoreModal>
      ) : null}

      {countSheet ? (
        <StoreModal title="Stock count" onClose={() => setCountSheet(null)} wide>
          <p className="ms-led-meta">Difference is In stock minus Physical count. Changes apply only when a school admin approves.</p>
          <div className="ms-table-wrap">
            <table className="ms-hostel-table">
              <thead>
                <tr>
                  <th>Items</th>
                  <th>Category</th>
                  <th>In stock</th>
                  <th>Physical count</th>
                  <th>Difference</th>
                  <th>Last count date</th>
                  <th>Comments</th>
                  <th>Last count by</th>
                </tr>
              </thead>
              <tbody>
                {countSheet.lines.map((line) => (
                  <tr key={line.id}>
                    <td>
                      {line.itemName}
                      {line.sizeLabel !== '—' ? ` · ${line.sizeLabel}` : ''}
                    </td>
                    <td>{line.categoryName}</td>
                    <td>{line.inStock}</td>
                    <td>
                      <input
                        className="ms-input"
                        defaultValue={line.physicalQty ?? ''}
                        disabled={countSheet.status !== 'draft'}
                        onBlur={(e) => void saveCountLine(line, e.target.value, line.comment)}
                      />
                    </td>
                    <td>{line.difference == null ? '—' : line.difference}</td>
                    <td>{line.lastCountDate ?? '—'}</td>
                    <td>
                      <input
                        className="ms-input"
                        defaultValue={line.comment}
                        disabled={countSheet.status !== 'draft'}
                        onBlur={(e) => void saveCountLine(line, String(line.physicalQty ?? ''), e.target.value)}
                      />
                    </td>
                    <td>{line.lastCountBy ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="ms-led-modal-actions">
            <button type="button" className="ms-led-secondary" onClick={() => setCountSheet(null)}>
              Close
            </button>
            {countSheet.status === 'draft' && caps?.canOps ? (
              <button type="button" className="ms-led-primary" onClick={() => void submitCount()}>
                Submit for approval
              </button>
            ) : null}
            {countSheet.status === 'submitted' && caps?.canApproveCount ? (
              <button type="button" className="ms-led-primary" onClick={() => void approveCount()}>
                Approve count
              </button>
            ) : null}
          </div>
        </StoreModal>
      ) : null}

      {detail ? (
        <StoreModal title={`${detail.asset.tagNumber} · ${detail.asset.description}`} onClose={() => setDetail(null)}>
          <p className="ms-led-meta">
            {detail.asset.status === 'disposed'
              ? 'Disposed records are kept. They are not deleted and cannot be allocated again.'
              : 'Allocate to staff or a department. Disposal is a school administrator action and keeps history.'}
          </p>
          {detail.disposal ? (
            <Alert tone="info">
              Disposed on {detail.disposal.disposedOn}: {detail.disposal.reason}
            </Alert>
          ) : null}
          <h3>History</h3>
          {detail.history.length === 0 ? (
            <p>No events recorded yet.</p>
          ) : (
            <ul className="ms-led-meta">
              {detail.history.map((h, i) => (
                <li key={`${h.at}-${i}`}>
                  {h.action} · {h.detail || '—'} · {formatWhen(h.at)}
                </li>
              ))}
            </ul>
          )}
          {detail.asset.status !== 'disposed' && caps?.canAssets ? (
            <>
              <form className="ms-hostel-stack" onSubmit={(e) => void allocateDetail(e)}>
                <span className="ms-label">Allocate / reassign</span>
                <div className="ms-perf-pills">
                  {(['none', 'staff', 'department'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      className={allocType === k ? 'ms-perf-pill ms-perf-pill--on' : 'ms-perf-pill'}
                      onClick={() => setAllocType(k)}
                    >
                      {k === 'none' ? 'No one' : k === 'staff' ? 'Staff' : 'Department'}
                    </button>
                  ))}
                </div>
                {allocType === 'staff' ? (
                  <div className="ms-store-suggest">
                    <TextField
                      id="alloc-staff"
                      label="Staff member"
                      placeholder="Name"
                      value={staffLabel}
                      onChange={async (e) => {
                        setStaffLabel(e.target.value);
                        setStaffId('');
                        if (e.target.value.trim().length < 1) return;
                        const res = await browserApi(`/store/staff?q=${encodeURIComponent(e.target.value)}`);
                        if (res.ok) setStaffHits(((await res.json()) as { staff: typeof staffHits }).staff);
                      }}
                    />
                    {staffHits.length > 0 && !staffId ? (
                      <ul>
                        {staffHits.map((s) => (
                          <li key={s.accountId}>
                            <button
                              type="button"
                              onClick={() => {
                                setStaffId(s.accountId);
                                setStaffLabel(s.name);
                                setStaffHits([]);
                              }}
                            >
                              {s.name}
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : null}
                {allocType === 'department' ? (
                  <TextField id="alloc-dept" name="department" label="Department or class" placeholder="e.g. Science" />
                ) : null}
                <TextField id="alloc-loc" name="location" label="Where it is" defaultValue={detail.asset.location} />
                <div className="ms-led-modal-actions">
                  <button type="submit" className="ms-led-primary">
                    Save allocation
                  </button>
                </div>
              </form>
              <form className="ms-hostel-stack" onSubmit={(e) => void disposeDetail(e)}>
                <TextField
                  id="disp-reason"
                  label="Dispose reason"
                  value={disposeReason}
                  onChange={(e) => setDisposeReason(e.target.value)}
                  required
                />
                <label className="ms-field">
                  <span className="ms-label">Disposed on</span>
                  <input className="ms-input" type="date" value={disposeOn} onChange={(e) => setDisposeOn(e.target.value)} required />
                </label>
                <div className="ms-led-modal-actions">
                  <button type="submit" className="ms-led-primary">
                    Record disposal
                  </button>
                </div>
              </form>
            </>
          ) : null}
          <div className="ms-led-modal-actions">
            <button type="button" className="ms-led-secondary" onClick={() => setDetail(null)}>
              Close
            </button>
          </div>
        </StoreModal>
      ) : null}

      {assetOpen ? (
        <StoreModal title="Add an asset" onClose={() => setAssetOpen(false)}>
          <form className="ms-hostel-stack" onSubmit={(e) => void addAsset(e)}>
            <div className="ms-hostel-datetime">
              <TextField id="asset-tag" name="tag" label="Tag number" placeholder="e.g. SKA/ICT/001" required />
              <label className="ms-field">
                <span className="ms-label">Category</span>
                <select className="ms-input" name="categoryId" required defaultValue={assetCats[0]?.id ?? ''}>
                  {assetCats.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <TextField id="asset-desc" name="description" label="What it is" placeholder="e.g. Epson projector EB-X06" required />
            <TextField id="asset-loc" name="location" label="Where it is" placeholder="e.g. ICT room, Principal's office" />
            <div>
              <span className="ms-label">Who has it</span>
              <div className="ms-perf-pills">
                {(['none', 'staff', 'department'] as const).map((k) => (
                  <button key={k} type="button" className={custodian === k ? 'ms-perf-pill ms-perf-pill--on' : 'ms-perf-pill'} onClick={() => setCustodian(k)}>
                    {k === 'none' ? 'No one' : k === 'staff' ? 'A member of staff' : 'A department or class'}
                  </button>
                ))}
              </div>
            </div>
            {custodian === 'staff' ? (
              <div className="ms-store-suggest">
                <TextField
                  id="asset-staff"
                  label="Staff member"
                  placeholder="Name"
                  value={staffLabel}
                  onChange={async (e) => {
                    setStaffLabel(e.target.value);
                    setStaffId('');
                    if (e.target.value.trim().length < 1) return;
                    const res = await browserApi(`/store/staff?q=${encodeURIComponent(e.target.value)}`);
                    if (res.ok) setStaffHits(((await res.json()) as { staff: typeof staffHits }).staff);
                  }}
                />
                {staffHits.length > 0 && !staffId ? (
                  <ul>
                    {staffHits.map((s) => (
                      <li key={s.accountId}>
                        <button
                          type="button"
                          onClick={() => {
                            setStaffId(s.accountId);
                            setStaffLabel(s.name);
                            setStaffHits([]);
                          }}
                        >
                          {s.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
            {custodian === 'department' ? (
              <TextField id="asset-dept" name="department" label="Department or class" placeholder="e.g. Science department" />
            ) : null}
            <div className="ms-hostel-datetime">
              <label className="ms-field">
                <span className="ms-label">Condition</span>
                <select className="ms-input" name="condition" defaultValue="good">
                  <option value="new">New</option>
                  <option value="good">Good</option>
                  <option value="fair">Fair</option>
                  <option value="poor">Poor</option>
                  <option value="broken">Broken</option>
                </select>
              </label>
              <label className="ms-field">
                <span className="ms-label">Status</span>
                <select className="ms-input" name="status" defaultValue="in_use">
                  <option value="in_use">In use</option>
                  <option value="in_store">In store</option>
                  <option value="under_repair">Under repair</option>
                </select>
              </label>
            </div>
            <div className="ms-hostel-datetime">
              <label className="ms-field">
                <span className="ms-label">Bought on (optional)</span>
                <input className="ms-input" type="date" name="boughtOn" />
              </label>
              <TextField id="asset-cost" name="cost" label="Cost in naira (optional)" />
            </div>
            <div className="ms-hostel-datetime">
              <TextField id="asset-serial" name="serial" label="Serial number (optional)" />
              <TextField id="asset-supplier" name="supplier" label="Supplier (optional)" />
            </div>
            <div className="ms-led-modal-actions">
              <button type="button" className="ms-led-secondary" onClick={() => setAssetOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="ms-led-primary">
                Add asset
              </button>
            </div>
          </form>
        </StoreModal>
      ) : null}
    </div>
  );
}
