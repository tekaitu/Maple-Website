import {AlertTriangle, CheckCircle2, Loader2, Power} from 'lucide-react';
import {useState} from 'react';
import type {StoreCosmeticDto} from '../../../../shared/bbmodel';
import {COSMETIC_CATEGORY_LABELS} from '../../../../shared/bbmodel';
import {mapleApiRequest} from '../../../context/PlatformContext';

interface CosmeticInventoryTabProps {
  cosmetics: StoreCosmeticDto[];
  onRefresh: () => Promise<void>;
  onNotice: (type: 'success' | 'error', text: string) => void;
}

export function CosmeticInventoryTab({
  cosmetics,
  onRefresh,
  onNotice,
}: CosmeticInventoryTabProps) {
  const [busyId, setBusyId] = useState<string | null>(null);

  const toggleDisabled = async (item: StoreCosmeticDto) => {
    setBusyId(item.id);
    const nextDisabled = !item.manuallyDisabled;
    const res = await mapleApiRequest<{cosmetic?: StoreCosmeticDto}>(
      `/api/v1/staff/cosmetics/${encodeURIComponent(item.id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({management: {manuallyDisabled: nextDisabled}}),
      },
    );
    setBusyId(null);
    if (!res.ok) {
      onNotice('error', res.data.error ?? 'Could not update availability.');
      return;
    }
    onNotice(
      'success',
      nextDisabled ? `Disabled purchases & claims for "${item.name}".` : `Re-enabled "${item.name}".`,
    );
    await onRefresh();
  };

  return (
    <div className="overflow-x-auto rounded-2xl border border-slate-900/10 bg-white dark:border-white/10 dark:bg-[#19191D]">
      <table className="w-full min-w-[780px] text-left text-xs">
        <thead className="border-b border-slate-900/10 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-white/10 dark:bg-[#121216] dark:text-[#9A948E]">
          <tr>
            <th className="px-4 py-3">Cosmetic</th>
            <th className="px-4 py-3">Mode</th>
            <th className="px-4 py-3">Purchases</th>
            <th className="px-4 py-3">Free Claims</th>
            <th className="px-4 py-3">Per Account</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3 text-right">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-900/5 dark:divide-white/5">
          {cosmetics.length === 0 ? (
            <tr>
              <td colSpan={7} className="px-4 py-10 text-center text-slate-500 dark:text-[#9A948E]">
                No cosmetics found.
              </td>
            </tr>
          ) : (
            cosmetics.map((item) => {
              const pCount = item.purchasesCount ?? 0;
              const pMax = item.maxTotalPurchases ?? null;
              const pRemaining = pMax === null ? null : Math.max(0, pMax - pCount);
              const cCount = item.claimsCount ?? 0;
              const cMax = item.maxTotalClaims ?? null;
              const cRemaining = cMax === null ? null : Math.max(0, cMax - cCount);
              const soldOut = pRemaining === 0;
              const claimsFull = cRemaining === 0;

              return (
                <tr key={item.id} className="hover:bg-slate-50/60 dark:hover:bg-white/[0.03]">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900 dark:text-white">{item.name}</div>
                    <div className="text-[11px] text-slate-500 dark:text-[#9A948E]">
                      {COSMETIC_CATEGORY_LABELS[item.category] ?? item.category}
                    </div>
                  </td>
                  <td className="px-4 py-3 capitalize text-slate-700 dark:text-[#D2CCC6]">
                    {item.availabilityMode ?? 'unlimited'}
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums text-slate-800 dark:text-[#D2CCC6]">
                    {pMax === null ? (
                      <span>{pCount} / ∞</span>
                    ) : (
                      <span className={soldOut ? 'font-bold text-rose-500' : ''}>
                        {pCount} / {pMax} ({pRemaining} left)
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums text-slate-800 dark:text-[#D2CCC6]">
                    {cMax === null ? (
                      <span>{cCount} / ∞</span>
                    ) : (
                      <span className={claimsFull ? 'font-bold text-amber-500' : ''}>
                        {cCount} / {cMax} ({cRemaining} left)
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums text-slate-700 dark:text-[#D2CCC6]">
                    {item.maxPurchasesPerAccount ?? 1}
                  </td>
                  <td className="px-4 py-3">
                    {item.manuallyDisabled ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-600 dark:text-rose-300">
                        <AlertTriangle className="h-3 w-3" />
                        Disabled
                      </span>
                    ) : item.isArchived ? (
                      <span className="rounded-md bg-slate-500/15 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Archived
                      </span>
                    ) : soldOut ? (
                      <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                        Sold Out
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" />
                        Active
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => void toggleDisabled(item)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                        item.manuallyDisabled
                          ? 'border-emerald-500/35 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300'
                          : 'border-rose-500/35 text-rose-700 hover:bg-rose-500/10 dark:text-rose-300'
                      }`}
                    >
                      {busyId === item.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Power className="h-3 w-3" />
                      )}
                      <span>{item.manuallyDisabled ? 'Enable' : 'Disable'}</span>
                    </button>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
