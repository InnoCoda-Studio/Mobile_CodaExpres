// src/utils/currency.ts
import AsyncStorage from '@react-native-async-storage/async-storage';

export type SupportedCurrency = 'NGN' | 'USD' | 'GBP' | 'EUR';

const STORAGE_KEY = '@codaexpress_active_currency';

const CURRENCY_CONFIG: Record<SupportedCurrency, { symbol: string; rate: number; locale: string }> = {
  NGN: { symbol: '₦', rate: 1, locale: 'en-NG' },
  USD: { symbol: '$', rate: 1500, locale: 'en-US' },
  GBP: { symbol: '£', rate: 1900, locale: 'en-GB' },
  EUR: { symbol: '€', rate: 1650, locale: 'de-DE' },
};

let activeCurrency: SupportedCurrency = 'NGN';
let listeners: ((curr: SupportedCurrency) => void)[] = [];

export const initCurrencyPreference = async () => {
  try {
    const saved = await AsyncStorage.getItem(STORAGE_KEY);
    if (saved && ['NGN', 'USD', 'GBP', 'EUR'].includes(saved)) {
      activeCurrency = saved as SupportedCurrency;
    }
  } catch (err) {
    console.log("Currency init error:", err);
  }
};

export const setActiveCurrency = async (currency: SupportedCurrency) => {
  activeCurrency = currency;
  await AsyncStorage.setItem(STORAGE_KEY, currency);
  listeners.forEach((cb) => cb(currency));
};

export const getActiveCurrency = (): SupportedCurrency => activeCurrency;

export const subscribeToCurrencyChanges = (callback: (curr: SupportedCurrency) => void) => {
  listeners.push(callback);
  return () => {
    listeners = listeners.filter((cb) => cb !== callback);
  };
};

export const formatInternationalPrice = (amountInNgn: number, currency: SupportedCurrency = activeCurrency): string => {
  const config = CURRENCY_CONFIG[currency] || CURRENCY_CONFIG.NGN;
  const converted = currency === 'NGN' ? amountInNgn : amountInNgn / config.rate;
  const rounded = Math.round(converted);
  return `${config.symbol}${rounded.toLocaleString(config.locale)}`;
};

export const parseInternationalPrice = (priceInput: string | number | undefined): number => {
  if (typeof priceInput === 'number' && Number.isFinite(priceInput)) return priceInput;
  const cleaned = String(priceInput || "").replace(/[^0-9.]/g, "");
  return Number(cleaned) || 0;
};