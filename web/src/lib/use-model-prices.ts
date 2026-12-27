import { useContext, useEffect, useState } from "react";
import { fetchRelayModels } from "./api";
import { createExpiringRequestCache, type ExpiringRequestCache } from "./expiring-request-cache";
import { formatModelPricing } from "./model-pricing";
import type { RelayTokenKind, RelayTokenModels } from "./relay-token-selection";
import { RelayTokenPreferencesContext } from "./use-relay-token-preferences";

type Prices = Map<string, { text: string; perRequest?: number }>;
type PriceBook = {
  request: ExpiringRequestCache<Prices>;
  prices?: Prices;
};

// Routing snapshots are replaced on account, key and upstream changes.
const books = new WeakMap<RelayTokenModels, Map<string, PriceBook>>();

function loadPrices(models: RelayTokenModels, name: string) {
  const byToken = books.get(models) ?? new Map<string, PriceBook>();
  books.set(models, byToken);
  const book: PriceBook = byToken.get(name) ?? { request: createExpiringRequestCache<Prices>(60_000) };
  byToken.set(name, book);
  return book.request.get(async () => {
    const response = await fetchRelayModels({ tokenName: name, includePricing: "cached" });
    const items = new Map(response.data?.map(item => [item.id?.trim().toLowerCase(), item]));
    const prices: Prices = new Map();
    for (const id of models[name]) {
      const key = id.toLowerCase();
      const item = items.get(key);
      const pricing = item?.pricing;
      const rate = pricing?.mode === "per_request" && pricing.currency === "USD" && pricing.rates?.length === 1 ? pricing.rates[0] : undefined;
      prices.set(key, {
        text: item ? formatModelPricing(pricing, response.pricing_error) : "未获取价格",
        perRequest: rate?.unit === "request" && Number.isFinite(rate.amount) && rate.amount >= 0 ? rate.amount : undefined,
      });
    }
    book.prices = prices;
    return prices;
  }).catch(() => {
    book.prices ??= new Map(models[name].map(id => [id.toLowerCase(), { text: "价格获取失败" }]));
  });
}

function usePriceBook(kind: RelayTokenKind | undefined, open: boolean) {
  const relay = useContext(RelayTokenPreferencesContext);
  const names = kind && relay ? relay.tokenNames[kind] : undefined;
  const models = relay?.isReady ? relay.modelsByToken : undefined;
  const [, refresh] = useState(0);

  useEffect(() => {
    if (!names?.length || !models) return;
    let active = true;
    for (const name of names) {
      const previous = books.get(models)?.get(name)?.prices;
      void loadPrices(models, name).then(() => {
        if (active && open && previous !== books.get(models)?.get(name)?.prices) refresh(version => version + 1);
      });
    }
    return () => { active = false; };
  }, [names, models, open]);

  if (!open || !names?.length) return;
  return { names, models, byToken: models && books.get(models) };
}

export function useImageEstimate(selected: string[], count: number) {
  const book = usePriceBook(selected.length > 1 ? "image" : undefined, true);
  if (!book?.models) return;
  const { names, models, byToken } = book;
  return estimateImageRequests(selected.map(model => names.flatMap(name => {
    const key = model.toLowerCase();
    if (!models[name]?.some(id => id.toLowerCase() === key)) return [];
    return [byToken?.get(name)?.prices?.get(key)?.perRequest];
  })), count);
}

export function estimateImageRequests(rates: (number | undefined)[][], count: number) {
  let low = 0, high = 0;
  for (const row of rates) {
    const prices = row.filter((rate): rate is number => rate !== undefined);
    if (!prices.length || prices.length !== row.length) return;
    low += Math.min(...prices) * count;
    high += Math.max(...prices) * count;
  }
  const usd = (value: number) => value.toLocaleString("en-US", { style: "currency", currency: "USD", maximumSignificantDigits: 8 });
  return low === high ? usd(low) : `${usd(low)}–${usd(high)}`;
}

export function useModelPrices(kind: RelayTokenKind | undefined, open: boolean) {
  const book = usePriceBook(kind, open);
  if (!book) return;
  const { names, byToken } = book;
  return (model: string) => {
    const quotes = new Set<string>();
    let pending = false;
    for (const name of names) {
      const prices = byToken?.get(name)?.prices;
      if (!prices) pending = true;
      const text = prices?.get(model.toLowerCase())?.text;
      if (text) quotes.add(text);
    }
    if (!quotes.size) return pending ? "" : "未提供定价";
    return Array.from(quotes).join("\n");
  };
}
