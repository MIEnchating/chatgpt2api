import { useContext, useEffect, useState } from "react";
import { fetchRelayModels } from "./api";
import { createExpiringRequestCache, type ExpiringRequestCache } from "./expiring-request-cache";
import { formatModelPricing } from "./model-pricing";
import type { RelayTokenKind, RelayTokenModels } from "./relay-token-selection";
import { RelayTokenPreferencesContext } from "./use-relay-token-preferences";

type Prices = Map<string, string>;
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
      prices.set(key, item ? formatModelPricing(item.pricing, response.pricing_error) : "未获取价格");
    }
    book.prices = prices;
    return prices;
  }).catch(() => {
    book.prices ??= new Map(models[name].map(id => [id.toLowerCase(), "价格获取失败"]));
  });
}

export function useModelPrices(kind: RelayTokenKind | undefined, open: boolean) {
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
  return (model: string) => {
    const byToken = models && books.get(models);
    const quotes = new Set<string>();
    let pending = false;
    for (const name of names) {
      const prices = byToken?.get(name)?.prices;
      if (!prices) pending = true;
      const text = prices?.get(model.toLowerCase());
      if (text) quotes.add(text);
    }
    if (!quotes.size) return pending ? "" : "未提供定价";
    return Array.from(quotes).join("\n");
  };
}
