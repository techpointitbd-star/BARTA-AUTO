import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  FileText,
  MapPin,
  MessageCircle,
  Phone,
  Printer,
  RotateCcw,
  X,
} from 'lucide-react';
import type { InventoryConfig, InventorySupplier } from '../types';
import { normalizeBdPhoneLocal } from '../utils/contact';
import { DEFAULT_DATE_FILTER, type DateFilterState } from '../utils/dateFilter';
import {
  buildSupplierInvoice,
  formatSupplierInvoiceText,
  inventoryUnitLabelBn,
} from '../utils/inventory';
import { formatNumberBn } from '../utils/productPricing';
import { DateFilterBar } from './DateFilterBar';

interface SupplierInvoiceModalProps {
  supplier: InventorySupplier;
  inventoryConfig: InventoryConfig;
  shopName?: string;
  shopPhone?: string;
  onClose: () => void;
}

const LINE_KIND_BADGE: Record<string, { label: string; className: string }> = {
  bulk_purchase: {
    label: 'বাল্ক কেনা',
    className: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  order_sourcing: {
    label: 'অর্ডার সোর্সিং',
    className: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  payment: {
    label: 'পেমেন্ট',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
};

function fmtMoney(n: number): string {
  return `৳${formatNumberBn(Math.round(n))}`;
}

export function SupplierInvoiceModal({
  supplier,
  inventoryConfig,
  shopName,
  shopPhone,
  onClose,
}: SupplierInvoiceModalProps) {
  const [dateFilter, setDateFilter] = useState<DateFilterState>(DEFAULT_DATE_FILTER);
  const [copied, setCopied] = useState(false);

  const invoice = useMemo(
    () => buildSupplierInvoice(inventoryConfig, supplier, dateFilter),
    [inventoryConfig, supplier, dateFilter]
  );

  const invoiceText = useMemo(
    () => formatSupplierInvoiceText(invoice, shopName, shopPhone),
    [invoice, shopName, shopPhone]
  );

  const whatsappHref = useMemo(() => {
    const local = normalizeBdPhoneLocal(supplier.phone || '');
    const waPhone = /^01[3-9]\d{8}$/.test(local) ? `88${local}` : '';
    const encoded = encodeURIComponent(invoiceText);
    return waPhone ? `https://wa.me/${waPhone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
  }, [supplier.phone, invoiceText]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(invoiceText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback copy via temporary textarea
      const ta = document.createElement('textarea');
      ta.value = invoiceText;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2200);
      } finally {
        document.body.removeChild(ta);
      }
    }
  }

  function handlePrint() {
    window.print();
  }

  const displayShopName = shopName?.trim() || 'আমাদের দোকান';

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/55 p-2 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`${supplier.name} ইনভয়েস ও হিসাব বিবরণী`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="supplier-invoice-print-root my-2 w-full max-w-4xl rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Top Action Toolbar (Hidden when printing) */}
        <div className="supplier-invoice-no-print flex flex-col gap-2.5 border-b border-slate-200 bg-slate-50/90 px-4 py-3 sm:flex-row sm:items-center sm:justify-between rounded-t-2xl">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0f766e]/10 text-[#0f766e]">
              <FileText className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-slate-900">সাপ্লায়ার ইনভয়েস ও হিসাব বিবরণী</h2>
              <p className="text-[11px] text-slate-500">
                সাপ্তাহিক, মাসিক বা নির্দিষ্ট তারিখে হিসাব দেখুন, প্রিন্ট বা WhatsApp-এ পাঠান
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              প্রিন্ট / PDF
            </button>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                copied
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                  : 'border-teal-200 bg-teal-50 text-[#064e3b] hover:bg-teal-100'
              }`}
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'কপি হয়েছে' : 'কপি করুন'}
            </button>
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f766e] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#115e59]"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              WhatsApp-এ পাঠান
            </a>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              aria-label="বন্ধ করুন"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Date Filter Bar (Hidden when printing) */}
        <div className="supplier-invoice-no-print border-b border-slate-100 px-4 py-3 sm:px-6">
          <DateFilterBar
            value={dateFilter}
            onChange={setDateFilter}
            matchCount={invoice.lines.length}
            countSuffix="টি লেনদেন"
            compact
          />
        </div>

        {/* Printable Invoice Content */}
        <div className="space-y-5 p-4 sm:p-6">
          {/* Header: Shop + Supplier + Period */}
          <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#0f766e]">
                সাপ্লায়ার ইনভয়েস / স্টেটমেন্ট
              </p>
              <h1 className="mt-0.5 text-xl font-bold text-slate-900">{displayShopName}</h1>
              {shopPhone?.trim() && (
                <p className="mt-0.5 text-xs text-slate-600">যোগাযোগ: {shopPhone.trim()}</p>
              )}
              <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700">
                <span>সময়কাল:</span>
                <span className="text-slate-900">{invoice.periodLabel}</span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs sm:min-w-[240px]">
              <p className="text-[10px] font-semibold text-slate-500">সাপ্লায়ার তথ্য</p>
              <p className="mt-0.5 text-base font-bold text-slate-900">{supplier.name}</p>
              {supplier.phone && (
                <p className="mt-1 flex items-center gap-1.5 text-slate-600">
                  <Phone className="h-3 w-3 text-slate-400" />
                  {supplier.phone}
                </p>
              )}
              {supplier.address && (
                <p className="mt-0.5 flex items-center gap-1.5 text-slate-600">
                  <MapPin className="h-3 w-3 text-slate-400" />
                  {supplier.address}
                </p>
              )}
              <p className="mt-2 border-t border-slate-200 pt-1.5 text-[11px] text-slate-500">
                তৈরির তারিখ: <span className="font-semibold text-slate-700">{invoice.generatedDate}</span>
              </p>
            </div>
          </div>

          {/* Summary KPI Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <p className="text-xs font-medium text-slate-500">মোট বিল (মাল নেওয়া)</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{fmtMoney(invoice.totalBill)}</p>
              <p className="mt-1 text-[11px] text-slate-500">
                বাল্ক: {fmtMoney(invoice.bulkTotal)} • অর্ডার: {fmtMoney(invoice.orderSourcingTotal)}
              </p>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
              <p className="text-xs font-medium text-emerald-800">মোট পেইড (দেওয়া হয়েছে)</p>
              <p className="mt-1 text-2xl font-bold text-emerald-900">{fmtMoney(invoice.totalPaid)}</p>
              <p className="mt-1 text-[11px] text-emerald-800/80">
                কেনার সময়: {fmtMoney(invoice.purchasePaid + invoice.orderSourcingPaid)} • বাকি শোধ:{' '}
                {fmtMoney(invoice.extraPaid)}
              </p>
            </div>

            <div
              className={`rounded-xl border p-3.5 ${
                invoice.periodDue > 0
                  ? 'border-amber-200 bg-amber-50/80'
                  : 'border-slate-200 bg-slate-50'
              }`}
            >
              <p
                className={`text-xs font-medium ${
                  invoice.periodDue > 0 ? 'text-amber-800' : 'text-slate-600'
                }`}
              >
                বাকি পাবে ({dateFilter.preset === 'all' ? 'সর্বমোট' : 'এই সময়ে'})
              </p>
              <p
                className={`mt-1 text-2xl font-bold ${
                  invoice.periodDue > 0 ? 'text-amber-900' : 'text-slate-900'
                }`}
              >
                {fmtMoney(invoice.periodDue)}
              </p>
              {dateFilter.preset !== 'all' && invoice.allTimeDue !== invoice.periodDue ? (
                <p className="mt-1 text-[11px] font-semibold text-amber-800">
                  সব মিলিয়ে মোট বকেয়া: {fmtMoney(invoice.allTimeDue)}
                </p>
              ) : (
                <p className="mt-1 text-[11px] text-slate-500">
                  {invoice.periodDue > 0 ? 'পরিশোধ বাকি আছে' : 'কোনো বাকি নেই'}
                </p>
              )}
            </div>
          </div>

          {/* Returned-to-supplier audit note */}
          {invoice.returnedToSupplierCount > 0 && (
            <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-xs text-sky-900">
              <RotateCcw className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-700" />
              <p>
                এই সময়ে <span className="font-bold">{formatNumberBn(invoice.returnedToSupplierCount)}</span> টি অর্ডার সাপ্লায়ারকে ফেরত দেওয়া হয়েছে (মূল্য{' '}
                <span className="font-bold">{fmtMoney(invoice.returnedToSupplierAmount)}</span>), তাই এগুলো মোট বিল ও পণ্যভিত্তিক হিসাব থেকে বাদ দেওয়া হয়েছে।
              </p>
            </div>
          )}

          {/* Product-wise Summary Table */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                পণ্যভিত্তিক হিসাব (কোন প্রোডাক্ট কতটুকু নেওয়া হয়েছে)
              </h3>
              <span className="text-[11px] font-medium text-slate-500">
                মোট {formatNumberBn(invoice.productRows.length)} টি পণ্য
              </span>
            </div>

            {invoice.productRows.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-6 text-center text-xs text-slate-500">
                নির্বাচিত সময়কালে এই সাপ্লায়ারের কাছ থেকে কোনো পণ্য নেওয়ার এন্ট্রি নেই।
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[460px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <th className="px-3.5 py-2.5">প্রোডাক্ট</th>
                      <th className="px-3.5 py-2.5 text-right">মোট পরিমাণ</th>
                      <th className="px-3.5 py-2.5 text-right">গড় দর</th>
                      <th className="px-3.5 py-2.5 text-right">মোট টাকা</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {invoice.productRows.map((row) => (
                      <tr key={row.key} className="hover:bg-slate-50/70">
                        <td className="px-3.5 py-2.5">
                          <p className="font-semibold text-slate-900">{row.productName}</p>
                          {(row.bulkQty > 0 && row.orderQty > 0) && (
                            <p className="text-[10px] text-slate-500">
                              বাল্ক: {formatNumberBn(row.bulkQty)} • অর্ডার: {formatNumberBn(row.orderQty)}{' '}
                              {inventoryUnitLabelBn(row.unit)}
                            </p>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-semibold text-slate-800 whitespace-nowrap">
                          {formatNumberBn(row.totalQty)} {inventoryUnitLabelBn(row.unit)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right text-slate-600 whitespace-nowrap">
                          {fmtMoney(row.avgRate)}/{inventoryUnitLabelBn(row.unit)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-bold text-slate-900 whitespace-nowrap">
                          {fmtMoney(row.totalAmount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-200 bg-slate-50 font-bold text-slate-900">
                      <td className="px-3.5 py-2.5" colSpan={3}>
                        সর্বমোট পণ্যের বিল
                      </td>
                      <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                        {fmtMoney(invoice.totalBill)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          {/* Chronological Detailed Ledger */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">তারিখ অনুযায়ী বিস্তারিত লেনদেন</h3>
              <span className="text-[11px] font-medium text-slate-500">
                মোট {formatNumberBn(invoice.lines.length)} টি এন্ট্রি
              </span>
            </div>

            {invoice.lines.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-6 text-center text-xs text-slate-500">
                নির্বাচিত সময়কালে কোনো লেনদেন পাওয়া যায়নি।
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <th className="px-3.5 py-2.5 whitespace-nowrap">তারিখ</th>
                      <th className="px-3.5 py-2.5 whitespace-nowrap">ধরন / রেফ</th>
                      <th className="px-3.5 py-2.5">বিবরণ</th>
                      <th className="px-3.5 py-2.5 text-right whitespace-nowrap">বিল</th>
                      <th className="px-3.5 py-2.5 text-right whitespace-nowrap">পেইড</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {invoice.lines.map((line) => {
                      const badge = LINE_KIND_BADGE[line.kind] || LINE_KIND_BADGE.bulk_purchase;
                      return (
                        <tr
                          key={line.id}
                          className={line.excludedFromBill ? 'bg-slate-50/60 text-slate-500' : 'hover:bg-slate-50/60'}
                        >
                          <td className="px-3.5 py-2.5 font-medium text-slate-700 whitespace-nowrap">
                            {line.date}
                          </td>
                          <td className="px-3.5 py-2.5 whitespace-nowrap">
                            <span
                              className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badge.className}`}
                            >
                              {line.refLabel}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5">
                            <p className={line.excludedFromBill ? 'line-through text-slate-500' : 'text-slate-800'}>
                              {line.description}
                            </p>
                            {line.note && (
                              <p className="mt-0.5 text-[10px] text-slate-500">{line.note}</p>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-semibold text-slate-900 whitespace-nowrap">
                            {line.excludedFromBill
                              ? 'বাদ'
                              : line.billAmount > 0
                                ? fmtMoney(line.billAmount)
                                : '—'}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-semibold text-emerald-700 whitespace-nowrap">
                            {line.paidAmount > 0 ? fmtMoney(line.paidAmount) : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-200 bg-slate-50 font-bold text-slate-900">
                      <td className="px-3.5 py-2.5" colSpan={3}>
                        মোট হিসাব
                      </td>
                      <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                        {fmtMoney(invoice.totalBill)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right text-emerald-800 whitespace-nowrap">
                        {fmtMoney(invoice.totalPaid)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          {/* Print footer note */}
          <div className="border-t border-slate-200 pt-3 flex flex-col gap-1 text-[11px] text-slate-500 sm:flex-row sm:items-center sm:justify-between">
            <span>{displayShopName} — হিসাব বিবরণী</span>
            <span>
              মোট বিল: {fmtMoney(invoice.totalBill)} • পেইড: {fmtMoney(invoice.totalPaid)} •{' '}
              <span className={invoice.periodDue > 0 ? 'font-bold text-amber-800' : 'font-semibold text-emerald-700'}>
                বাকি: {fmtMoney(invoice.periodDue)}
              </span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
