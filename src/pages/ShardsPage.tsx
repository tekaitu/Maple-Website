import {FormEvent, useEffect, useRef, useState} from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Gift,
  History,
  Info,
  ShieldCheck,
  Ticket,
  Wallet,
} from 'lucide-react';
import {MapleShardIcon} from '../components/MapleShardIcon';
import {usePlatform} from '../context/PlatformContext';
import {MAPLE_SHARDS_BUNDLES} from '../data/platformCatalog';

export function ShardsPage() {
  const {account, transactions, triggerBackendNotice, navigate} = usePlatform();

  const [giftRecipient, setGiftRecipient] = useState('');
  const [giftBundleId, setGiftBundleId] = useState(MAPLE_SHARDS_BUNDLES[1].id);
  const [bundleDropdownOpen, setBundleDropdownOpen] = useState(false);
  const [giftMessage, setGiftMessage] = useState('');
  const [giftConfirmed, setGiftConfirmed] = useState(false);
  const [promoCode, setPromoCode] = useState('');
  const bundleDropdownRef = useRef<HTMLDivElement | null>(null);

  const selectedGiftBundle =
    MAPLE_SHARDS_BUNDLES.find((b) => b.id === giftBundleId) ?? MAPLE_SHARDS_BUNDLES[0];

  useEffect(() => {
    if (!bundleDropdownOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setBundleDropdownOpen(false);
      }
    };
    const onPointerDown = (event: MouseEvent) => {
      if (
        bundleDropdownRef.current &&
        !bundleDropdownRef.current.contains(event.target as Node)
      ) {
        setBundleDropdownOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [bundleDropdownOpen]);

  const handleGiftSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedHandle = giftRecipient.trim();
    if (!trimmedHandle || !giftConfirmed) return;

    triggerBackendNotice({
      title: `Gift ${selectedGiftBundle.totalShards.toLocaleString()} Maple Shards to @${trimmedHandle}`,
      method: 'POST',
      endpoint: '/api/v1/shards/checkout',
      summary:
        'Gifting creates a server-verified bundle checkout for the confirmed recipient handle. No payment provider is connected yet.',
      details: [
        `Bundle: ${selectedGiftBundle.name} (${selectedGiftBundle.totalShards.toLocaleString()} Maple Shards)`,
        `Recipient Maple Handle: @${trimmedHandle}`,
        giftMessage.trim()
          ? `Optional Gift Message: "${giftMessage.trim()}"`
          : 'No optional message attached',
        'Direct player-to-player wallet transfers are disabled.',
      ],
    });
  };

  const handlePromoSubmit = (event: FormEvent) => {
    event.preventDefault();
    const code = promoCode.trim().toUpperCase();
    if (!code) return;

    triggerBackendNotice({
      title: `Redeem Code "${code}"`,
      method: 'POST',
      endpoint: '/api/v1/shards/redeem',
      summary:
        'Promotional codes are validated exclusively server-side once the Maple Platform backend is connected.',
      details: [
        `Submitted Code: ${code}`,
        'Requires authenticated Maple Account and server redemption ledger.',
      ],
    });
  };

  return (
    <section className="py-12 sm:py-16">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        {/* Currency Header & Real Player Wallet */}
        <div className="grid grid-cols-1 gap-6 border-b border-slate-900/10 pb-8 lg:grid-cols-12 dark:border-white/10">
          <div className="lg:col-span-7">
            <p className="inline-flex items-center gap-2.5 text-xs font-bold tracking-wider text-[#E25303] uppercase dark:text-[#FFB58A]">
              <MapleShardIcon className="h-6 w-6" />
              <span>Maple Shards · Official Virtual Currency</span>
            </p>
            <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl dark:text-white">
              Maple Shards Wallet &amp; Bundles.
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-[#E8C5B3]">
              <strong className="font-semibold text-slate-950 dark:text-white">
                Maple Shards
              </strong>{' '}
              are Maple&apos;s internal platform tokens—not a cryptocurrency. Proposed bundle
              quantities are listed below; regional pricing and payment checkout remain
              server-configurable.
            </p>
          </div>

          {/* Real Player Wallet Card */}
          <div className="rounded-2xl border border-[#E25303]/25 bg-gradient-to-br from-white to-[#FFF3EC] p-5 shadow-xs lg:col-span-5 dark:border-[#FF8A47]/25 dark:from-[#2E1001] dark:to-[#1F0A01]">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#E25303] dark:text-[#FFB58A]">
                <Wallet className="h-4 w-4" aria-hidden="true" />
                <span>Player Wallet</span>
              </span>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-[#C99B83]">
                {account ? `@${account.handle}` : 'Signed Out'}
              </span>
            </div>

            {account ? (
              <div className="mt-3">
                <div className="flex items-center gap-3 font-mono text-3xl font-extrabold tabular-nums text-[#E25303] dark:text-[#FFB58A]">
                  <MapleShardIcon className="h-9 w-9" />
                  <span>{account.shardsBalance.toLocaleString()}</span>
                  <span className="text-base font-bold">Shards</span>
                </div>
                <p className="mt-1.5 text-xs text-slate-600 dark:text-[#E8C5B3]">
                  Pending:{' '}
                  <span className="font-mono tabular-nums">
                    {account.pendingShardsBalance.toLocaleString()} Shards
                  </span>
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => navigate('account', 'wallet')}
                    className="rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
                  >
                    Manage Account Wallet
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-3">
                <p className="text-sm font-semibold text-slate-950 dark:text-white">
                  Sign in to view your Maple Shards wallet.
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-[#E8C5B3]">
                  Sign in with Microsoft to connect your Maple profile.
                </p>
                <div className="mt-4">
                  <button
                    type="button"
                    onClick={() => navigate('account')}
                    className="rounded-lg bg-[#E25303] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
                  >
                    Sign in with Microsoft
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Maple Shards Bundles Grid */}
        <div className="mt-10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
              Maple Shards Bundles
            </h2>
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-[#C99B83]">
              <Info className="h-3.5 w-3.5 text-[#E25303] dark:text-[#FFB58A]" aria-hidden="true" />
              <span>Proposed quantities · Payment provider &amp; pricing configurable</span>
            </span>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-5">
            {MAPLE_SHARDS_BUNDLES.map((bundle) => (
              <article
                key={bundle.id}
                className={`flex flex-col justify-between rounded-2xl border p-5 shadow-xs transition-colors ${
                  bundle.isFeatured
                    ? 'border-[#E25303]/45 bg-gradient-to-b from-[#FFF3EC] to-white dark:border-[#FF8A47]/45 dark:from-[#381402] dark:to-[#2E1001]'
                    : 'border-slate-900/10 bg-white/90 dark:border-white/[0.12] dark:bg-[#2E1001]/90'
                }`}
              >
                <div>
                  <span className="text-xs font-bold text-slate-950 dark:text-white">
                    {bundle.name}
                  </span>

                  <div className="mt-3 flex items-center gap-2.5 font-mono text-2xl font-extrabold tabular-nums text-[#E25303] dark:text-[#FFB58A]">
                    <MapleShardIcon className="h-8 w-8" />
                    <span>{bundle.totalShards.toLocaleString()}</span>
                  </div>

                  <p className="mt-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                    {bundle.bonusShards > 0
                      ? `${bundle.baseShards.toLocaleString()} Base + ${bundle.bonusShards.toLocaleString()} Bonus`
                      : `${bundle.baseShards.toLocaleString()} Base Allocation`}
                  </p>

                  <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-[#E8C5B3]">
                    {bundle.description}
                  </p>
                </div>

                <div className="mt-5 border-t border-slate-900/10 pt-3.5 dark:border-white/10">
                  <button
                    type="button"
                    onClick={() => {
                      if (!account) {
                        navigate('account');
                        return;
                      }
                      triggerBackendNotice({
                        title: `Checkout: ${bundle.name} (${bundle.totalShards.toLocaleString()} Maple Shards)`,
                        method: 'POST',
                        endpoint: '/api/v1/shards/checkout',
                        summary:
                          'Maple Shards checkout requires an active payment provider integration. No charge was made and no fake tokens were added.',
                        details: [
                          `Account: @${account.handle}`,
                          `Bundle: ${bundle.name} (${bundle.totalShards.toLocaleString()} Maple Shards)`,
                        ],
                      });
                    }}
                    className="w-full rounded-lg bg-[#E25303] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
                  >
                    {account ? 'Buy Bundle' : 'Sign In to Buy'}
                  </button>
                </div>
              </article>
            ))}
          </div>
        </div>

        {/* Gift Maple Shards + Redeem Code */}
        <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleGiftSubmit}
            className="rounded-2xl border border-slate-900/10 bg-white/90 p-6 shadow-xs lg:col-span-7 dark:border-white/[0.12] dark:bg-[#2E1001]/90"
          >
            <div className="flex items-center gap-2 text-xs font-bold tracking-wide text-[#E25303] uppercase dark:text-[#FFB58A]">
              <Gift className="h-4 w-4" aria-hidden="true" />
              <span>Gift Maple Shards</span>
            </div>
            <h2 className="mt-1.5 font-display text-xl font-bold text-slate-950 dark:text-white">
              Gift a Maple Shards bundle to another player.
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-[#E8C5B3]">
              Purchases a Maple Shards bundle directly for another Maple Account. Direct
              wallet-to-wallet transfers are disabled.
            </p>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="gift-recipient"
                  className="block text-xs font-semibold text-slate-700 dark:text-[#F4D9CA]"
                >
                  Recipient Maple Handle
                </label>
                <input
                  id="gift-recipient"
                  type="text"
                  required
                  value={giftRecipient}
                  onChange={(e) => setGiftRecipient(e.target.value)}
                  placeholder="Recipient handle"
                  className="mt-1.5 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-sm text-slate-950 placeholder:text-slate-400 focus:border-[#E25303] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#160701] dark:text-white dark:focus:border-[#FFB58A]"
                />
              </div>

              <div ref={bundleDropdownRef} className="relative">
                <label
                  id="gift-bundle-label"
                  htmlFor="gift-bundle-button"
                  className="block text-xs font-semibold text-slate-700 dark:text-[#F4D9CA]"
                >
                  Maple Shards Bundle
                </label>
                <button
                  id="gift-bundle-button"
                  type="button"
                  aria-haspopup="listbox"
                  aria-expanded={bundleDropdownOpen}
                  aria-labelledby="gift-bundle-label gift-bundle-button"
                  onClick={() => setBundleDropdownOpen((prev) => !prev)}
                  className={`mt-1.5 flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm transition-colors focus:outline-none ${
                    bundleDropdownOpen
                      ? 'border-[#E25303] bg-white ring-2 ring-[#E25303]/15 dark:border-[#FFB58A] dark:bg-[#1E0A02] dark:ring-[#FFB58A]/15'
                      : 'border-slate-900/12 bg-slate-50 hover:border-[#E25303]/45 hover:bg-white dark:border-white/15 dark:bg-[#160701] dark:hover:border-[#FFB58A]/45 dark:hover:bg-[#1E0A02]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <MapleShardIcon className="h-5 w-5" />
                    <span className="truncate font-semibold text-slate-950 dark:text-white">
                      {selectedGiftBundle.name}
                    </span>
                    <span className="shrink-0 font-mono text-xs font-bold tabular-nums text-[#E25303] dark:text-[#FFB58A]">
                      · {selectedGiftBundle.totalShards.toLocaleString()}
                    </span>
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-slate-500 transition-transform duration-150 dark:text-[#C99B83] ${
                      bundleDropdownOpen ? 'rotate-180 text-[#E25303] dark:text-[#FFB58A]' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {bundleDropdownOpen && (
                  <div
                    role="listbox"
                    aria-labelledby="gift-bundle-label"
                    className="absolute right-0 left-0 z-30 mt-2 overflow-hidden rounded-2xl border border-[#E25303]/20 bg-white p-1.5 shadow-[0_18px_44px_rgba(15,23,42,0.16)] dark:border-white/15 dark:bg-[#220B02] dark:shadow-[0_20px_50px_rgba(0,0,0,0.68)]"
                  >
                    {MAPLE_SHARDS_BUNDLES.map((b) => {
                      const isSelected = b.id === selectedGiftBundle.id;
                      return (
                        <button
                          key={b.id}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => {
                            setGiftBundleId(b.id);
                            setBundleDropdownOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                            isSelected
                              ? 'bg-[#FFF3EC] text-slate-950 dark:bg-[#381402] dark:text-white'
                              : 'text-slate-700 hover:bg-[#FFF3EC]/70 dark:text-[#F4D9CA] dark:hover:bg-[#331100]'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <MapleShardIcon className="h-6 w-6" />
                            <span className="min-w-0">
                              <span className="block truncate text-xs font-bold text-slate-950 dark:text-white">
                                {b.name}
                              </span>
                              <span className="block truncate text-[11px] text-slate-500 dark:text-[#C99B83]">
                                {b.bonusShards > 0
                                  ? `${b.baseShards.toLocaleString()} + ${b.bonusShards.toLocaleString()} bonus`
                                  : `${b.baseShards.toLocaleString()} base shards`}
                              </span>
                            </span>
                          </span>

                          <span className="flex shrink-0 items-center gap-2">
                            <span className="font-mono text-xs font-bold tabular-nums text-[#E25303] dark:text-[#FFB58A]">
                              {b.totalShards.toLocaleString()}
                            </span>
                            <Check
                              className={`h-3.5 w-3.5 text-[#E25303] dark:text-[#FFB58A] ${
                                isSelected ? 'opacity-100' : 'opacity-0'
                              }`}
                              aria-hidden="true"
                            />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-4">
              <label
                htmlFor="gift-message"
                className="block text-xs font-semibold text-slate-700 dark:text-[#F4D9CA]"
              >
                Optional Gift Message
              </label>
              <input
                id="gift-message"
                type="text"
                maxLength={140}
                value={giftMessage}
                onChange={(e) => setGiftMessage(e.target.value)}
                placeholder="Optional note for the recipient"
                className="mt-1.5 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-sm text-slate-950 placeholder:text-slate-400 focus:border-[#E25303] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#160701] dark:text-white dark:focus:border-[#FFB58A]"
              />
            </div>

            <label className="mt-4 flex items-start gap-2.5 text-xs text-slate-600 dark:text-[#E8C5B3]">
              <input
                type="checkbox"
                checked={giftConfirmed}
                onChange={(e) => setGiftConfirmed(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-[#E25303] focus:ring-[#E25303]"
              />
              <span>I confirm the recipient Maple handle before proceeding to checkout.</span>
            </label>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-900/10 pt-4 dark:border-white/10">
              <div className="inline-flex items-center gap-2 font-mono text-xs font-bold tabular-nums text-[#E25303] dark:text-[#FFB58A]">
                <MapleShardIcon className="h-6 w-6" />
                <span>{selectedGiftBundle.totalShards.toLocaleString()} Maple Shards</span>
              </div>
              <button
                type="submit"
                disabled={!giftRecipient.trim() || !giftConfirmed}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>Continue to Gift Checkout</span>
              </button>
            </div>
          </form>

          <div className="flex flex-col justify-between gap-6 lg:col-span-5">
            <form
              onSubmit={handlePromoSubmit}
              className="rounded-2xl border border-slate-900/10 bg-white/90 p-6 shadow-xs dark:border-white/[0.12] dark:bg-[#2E1001]/90"
            >
              <div className="flex items-center gap-2 text-xs font-bold tracking-wide text-[#E25303] uppercase dark:text-[#FFB58A]">
                <Ticket className="h-4 w-4" aria-hidden="true" />
                <span>Redeem Code</span>
              </div>
              <h2 className="mt-1.5 font-display text-xl font-bold text-slate-950 dark:text-white">
                Redeem a Maple Shards code.
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-[#E8C5B3]">
                Enter an official Maple event or creator code to credit your account once backend
                redemption is enabled.
              </p>

              <div className="mt-4 flex gap-2">
                <input
                  type="text"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value)}
                  placeholder="MAPLE-XXXX-XXXX"
                  aria-label="Promotional redemption code"
                  className="w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-sm uppercase text-slate-950 placeholder:text-slate-400 focus:border-[#E25303] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#160701] dark:text-white dark:focus:border-[#FFB58A]"
                />
                <button
                  type="submit"
                  disabled={!promoCode.trim()}
                  className="shrink-0 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
                >
                  Redeem
                </button>
              </div>
            </form>

            <div className="rounded-2xl border border-slate-900/10 bg-[#FFF3EC]/85 p-5 dark:border-white/[0.1] dark:bg-[#2E1001]/80">
              <p className="flex items-center gap-2 text-xs font-bold text-slate-950 dark:text-white">
                <CheckCircle2 className="h-4 w-4 text-[#E25303] dark:text-[#FFB58A]" />
                <span>Wallet Rules</span>
              </p>
              <ul className="mt-2.5 space-y-1.5 text-xs text-slate-600 dark:text-[#E8C5B3]">
                <li>• Real profiles start cleanly at 0 Shards with zero synthetic balances.</li>
                <li>• Server ACID transactions handle all future purchases and gifts.</li>
                <li>• Regional pricing and bonus rates stay server-configurable.</li>
              </ul>
            </div>
          </div>
        </div>

        {/* Transaction History */}
        <div className="mt-10 rounded-2xl border border-slate-900/10 bg-white/90 p-6 shadow-xs dark:border-white/[0.12] dark:bg-[#2E1001]/90">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[#E25303] dark:text-[#FFB58A]" aria-hidden="true" />
              <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                Transaction History
              </h2>
            </div>
          </div>

          {!account ? (
            <p className="mt-4 text-xs text-slate-500 dark:text-[#C99B83]">
              Sign in to your Maple Account to view your Maple Shards transaction history.
            </p>
          ) : transactions.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500 dark:text-[#C99B83]">
              No Maple Shards transactions yet on @{account.handle}.
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
