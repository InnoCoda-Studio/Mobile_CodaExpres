import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  RefreshControl,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import axiosInstance from "../api/client";

const MAPBOX_TOKEN = process.env.EXPO_PUBLIC_MAPBOX_TOKEN;

type Props = {
  navigation?: any;
  onBack?: () => void;
  onSelectOrder?: (order: any) => void;
};

interface OrderItem {
  id: string;
  pickup: string;
  dropoff: string;
  distance: string;
  earnings: string;
  earningsNumeric: number;
  packageType: string;
  status: "completed" | "cancelled" | "active";
  rawStatus: string;
  date: string;
  time: string;
  raw: any;
}

const GENERIC_PLACES = new Set([
  "lagos",
  "lagos, nigeria",
  "nigeria",
  "pickup location",
  "dropoff location",
  "drop-off location",
  "unknown",
  "n/a",
]);

function isGenericPlace(val: string): boolean {
  const normalized = val.trim().toLowerCase();
  return !normalized || GENERIC_PLACES.has(normalized);
}

function parseAmount(raw: unknown): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  if (typeof raw === "string") {
    const cleaned = raw.replace(/[^0-9.-]/g, "");
    const num = parseFloat(cleaned);
    return Number.isNaN(num) ? 0 : num;
  }
  return 0;
}

function parseCoord(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "string") {
    const n = parseFloat(raw.trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function formatNaira(amount: number): string {
  return `₦${Math.round(amount).toLocaleString("en-NG")}`;
}

function formatDistance(raw: unknown): string {
  const num = parseAmount(raw);
  if (num > 0) return `${num.toFixed(1)} km`;
  if (typeof raw === "string" && raw.trim().toLowerCase().includes("km")) {
    return raw.trim();
  }
  return "—";
}

function pickStringField(obj: any, keys: string[]): string {
  if (!obj || typeof obj !== "object") return "";
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) {
      return val.trim();
    }
    if (val && typeof val === "object") {
      const nested =
        val.full_address ||
        val.address ||
        val.place_name ||
        val.name ||
        val.street ||
        "";
      if (typeof nested === "string" && nested.trim()) {
        return nested.trim();
      }
    }
  }
  return "";
}

function extractLocationAddress(
  item: any,
  kind: "pickup" | "dropoff",
  fallback: string
): string {
  const prefix = kind === "pickup" ? "pickup" : "dropoff";
  const altPrefix = kind === "pickup" ? "origin" : "destination";

  // 1. Collect candidate strings from street, landmark, place, and address fields
  const streetCandidates = [
    pickStringField(item, [
      `${prefix}_street`,
      `${prefix}_street_name`,
      `${prefix}_road`,
      `${prefix}_landmark`,
      `${prefix}_area`,
      `${prefix}_sublocality`,
      `${prefix}_neighbourhood`,
      `${prefix}_neighborhood`,
    ]),
  ].filter(Boolean);

  const primaryAddress = pickStringField(item, [
    `${prefix}_full_address`,
    `${prefix}_formatted_address`,
    `${prefix}_address`,
    `${prefix}_location`,
    prefix,
    `${altPrefix}_address`,
    `${altPrefix}_location`,
    altPrefix,
    `${prefix}_place_name`,
    `${prefix}_name`,
  ]);

  const cityState = pickStringField(item, [
    `${prefix}_city`,
    `${prefix}_lga`,
    `${prefix}_state`,
  ]);

  // If we have a specific street/landmark and primaryAddress is just "Lagos, Nigeria", combine them
  if (streetCandidates.length > 0 && isGenericPlace(primaryAddress)) {
    const parts = [...streetCandidates];
    if (cityState && !parts.some((p) => p.toLowerCase().includes(cityState.toLowerCase()))) {
      parts.push(cityState);
    }
    if (primaryAddress) {
      parts.push(primaryAddress);
    }
    return parts.join(", ");
  }

  if (primaryAddress) {
    return primaryAddress;
  }

  if (streetCandidates.length > 0) {
    return streetCandidates.join(", ");
  }

  return fallback;
}

function extractLatLng(
  item: any,
  kind: "pickup" | "dropoff"
): { lat: number; lng: number } | null {
  const prefix = kind === "pickup" ? "pickup" : "dropoff";
  const altPrefix = kind === "pickup" ? "origin" : "destination";

  const lat =
    parseCoord(item?.[`${prefix}_latitude`]) ??
    parseCoord(item?.[`${prefix}_lat`]) ??
    parseCoord(item?.[`${altPrefix}_lat`]) ??
    parseCoord(item?.[prefix]?.latitude) ??
    parseCoord(item?.[prefix]?.lat);

  const lng =
    parseCoord(item?.[`${prefix}_longitude`]) ??
    parseCoord(item?.[`${prefix}_lng`]) ??
    parseCoord(item?.[`${prefix}_lon`]) ??
    parseCoord(item?.[`${altPrefix}_lng`]) ??
    parseCoord(item?.[prefix]?.longitude) ??
    parseCoord(item?.[prefix]?.lng);

  if (
    lat !== null &&
    lng !== null &&
    Math.abs(lat) > 0.0001 &&
    Math.abs(lng) > 0.0001
  ) {
    return { lat, lng };
  }
  return null;
}

async function reverseGeocodePlace(lat: number, lng: number): Promise<string | null> {
  if (!MAPBOX_TOKEN) return null;
  try {
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json?types=address,poi,neighborhood,locality&limit=1&access_token=${encodeURIComponent(
      MAPBOX_TOKEN
    )}`;
    const res = await fetch(url);
    const data = await res.json();
    const feature = data?.features?.[0];
    const placeName =
      typeof feature?.place_name === "string"
        ? feature.place_name.trim()
        : typeof feature?.text === "string"
        ? feature.text.trim()
        : "";
    return placeName || null;
  } catch {
    return null;
  }
}

function getCustomerInfo(item: any) {
  const customer =
    item?.customer ??
    item?.customer_details ??
    item?.client ??
    item?.user ??
    item?.customer_user ??
    {};

  const firstName = String(
    customer?.first_name ?? customer?.firstName ?? ""
  ).trim();
  const lastName = String(
    customer?.last_name ?? customer?.lastName ?? ""
  ).trim();

  const name = String(
    customer?.full_name ??
      customer?.fullName ??
      customer?.name ??
      item?.customer_name ??
      item?.customer_full_name ??
      item?.client_name ??
      [firstName, lastName].filter(Boolean).join(" ") ??
      ""
  ).trim();

  const phone = String(
    customer?.phone_number ??
      customer?.phone ??
      customer?.mobile ??
      item?.customer_phone ??
      item?.customer_phone_number ??
      item?.client_phone ??
      ""
  ).trim();

  const email = String(
    customer?.email ?? item?.customer_email ?? item?.client_email ?? ""
  ).trim();

  return {
    name: name || "Customer name unavailable",
    phone: phone || "Phone number unavailable",
    email,
  };
}

function normalizeStatus(
  rawStatus: unknown
): "completed" | "cancelled" | "active" {
  const s = String(rawStatus || "").toUpperCase();
  if (s === "COMPLETED" || s === "DELIVERED") return "completed";
  if (s === "CANCELLED" || s === "CANCELED" || s === "FAILED") {
    return "cancelled";
  }
  return "active";
}

function extractOrders(data: any): any[] {
  if (!data) return [];
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.results)) return data.results;
  if (Array.isArray(data?.orders)) return data.orders;
  if (data?.order && typeof data.order === "object") return [data.order];
  if (data?.active_order && typeof data.active_order === "object") {
    return [data.active_order];
  }
  if (data?.id !== undefined && data?.id !== null) return [data];
  return [];
}

async function fetchHistoryWithFallback(): Promise<any[]> {
  try {
    const res = await axiosInstance.get("orders/rider/history/", {
      timeout: 10000,
    });
    return extractOrders(res.data);
  } catch (err: any) {
    const status = err?.response?.status;
    if (status === 404) {
      try {
        const fallbackRes = await axiosInstance.get("orders/history/", {
          timeout: 10000,
        });
        return extractOrders(fallbackRes.data);
      } catch (fallbackErr: any) {
        console.log(
          "History fallback failed:",
          fallbackErr?.response?.status,
          fallbackErr?.response?.data || fallbackErr?.message
        );
        return [];
      }
    }
    console.log(
      "Rider history fetch failed:",
      status,
      err?.response?.data || err?.message
    );
    return [];
  }
}

function mapOrder(item: any, index = 0): OrderItem {
  const earned = parseAmount(
    item?.final_earnings ??
      item?.dynamic_earnings ??
      item?.base_earnings ??
      item?.rider_earning ??
      item?.earnings ??
      0
  );

  let dateStr = String(item?.date || "").trim();
  let timeStr = String(item?.time || "").trim();
  if (!dateStr && item?.created_at) {
    const dt = new Date(item.created_at);
    if (!Number.isNaN(dt.getTime())) {
      dateStr = dt.toLocaleDateString("en-NG", {
        day: "numeric",
        month: "short",
      });
      if (!timeStr) {
        timeStr = dt.toLocaleTimeString("en-NG", {
          hour: "2-digit",
          minute: "2-digit",
        });
      }
    }
  }

  const rawId = item?.id ?? item?.order_id ?? item?.reference;
  const safeId =
    rawId !== undefined && rawId !== null && String(rawId).trim() !== ""
      ? String(rawId)
      : `run-${index}`;

  return {
    id: safeId,
    pickup: extractLocationAddress(item, "pickup", "Pickup location"),
    dropoff: extractLocationAddress(item, "dropoff", "Dropoff location"),
    distance: formatDistance(item?.distance_km ?? item?.distance),
    earnings: formatNaira(earned),
    earningsNumeric: earned,
    packageType: String(
      item?.package_type || item?.packageType || "Parcel Delivery"
    ),
    status: normalizeStatus(item?.status),
    rawStatus: String(item?.status || "").toUpperCase(),
    date: dateStr || "Recent",
    time: timeStr,
    raw: item,
  };
}

export default function RiderOrdersScreen({
  navigation,
  onBack = () => {},
  onSelectOrder = () => {},
}: Props) {
  const insets = useSafeAreaInsets();
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [filter, setFilter] = useState<
    "all" | "active" | "completed" | "cancelled"
  >("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);

  const enrichGenericAddresses = useCallback(async (items: OrderItem[]) => {
    const updated = await Promise.all(
      items.map(async (ord) => {
        let nextPickup = ord.pickup;
        let nextDropoff = ord.dropoff;

        if (isGenericPlace(nextPickup)) {
          const pCoord = extractLatLng(ord.raw, "pickup");
          if (pCoord) {
            const resolved = await reverseGeocodePlace(pCoord.lat, pCoord.lng);
            if (resolved) nextPickup = resolved;
          }
        }

        if (isGenericPlace(nextDropoff)) {
          const dCoord = extractLatLng(ord.raw, "dropoff");
          if (dCoord) {
            const resolved = await reverseGeocodePlace(dCoord.lat, dCoord.lng);
            if (resolved) nextDropoff = resolved;
          }
        }

        if (nextPickup !== ord.pickup || nextDropoff !== ord.dropoff) {
          return { ...ord, pickup: nextPickup, dropoff: nextDropoff };
        }
        return ord;
      })
    );
    setOrders(updated);
  }, []);

  const fetchOrders = useCallback(
    async (pullRefresh = false) => {
      if (pullRefresh) setIsRefreshing(true);
      else setIsLoading(true);
      setLoadError(null);

      try {
        const [historyItems, activeRes] = await Promise.all([
          fetchHistoryWithFallback(),
          axiosInstance
            .get("orders/active/", { timeout: 10000 })
            .then((res) => extractOrders(res.data))
            .catch((err: any) => {
              const st = err?.response?.status;
              if (st && st !== 404 && st !== 204) {
                console.log(
                  "Active orders fetch failed:",
                  st,
                  err?.response?.data || err?.message
                );
              }
              return [];
            }),
        ]);

        const merged = new Map<string, OrderItem>();

        activeRes.forEach((item, idx) => {
          const mapped = mapOrder(item, idx);
          merged.set(mapped.id, mapped);
        });

        historyItems.forEach((item, idx) => {
          const mapped = mapOrder(item, idx + 1000);
          if (!merged.has(mapped.id)) {
            merged.set(mapped.id, mapped);
          }
        });

        const initialList = Array.from(merged.values());
        setOrders(initialList);
        enrichGenericAddresses(initialList);
      } catch (err: any) {
        console.log("Failed to fetch rider orders:", err);
        setLoadError("Could not sync delivery runs from server.");
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [enrichGenericAddresses]
  );

  useEffect(() => {
    fetchOrders(false);
    const unsub = navigation?.addListener?.("focus", () => fetchOrders(false));
    return () => unsub?.();
  }, [fetchOrders, navigation]);

  const filteredOrders = orders.filter((order) => {
    const matchesFilter = filter === "all" || order.status === filter;
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      order.id.toLowerCase().includes(q) ||
      order.pickup.toLowerCase().includes(q) ||
      order.dropoff.toLowerCase().includes(q) ||
      order.packageType.toLowerCase().includes(q);
    return matchesFilter && matchesSearch;
  });

  const activeOrders = orders.filter((o) => o.status === "active");
  const completedOrders = orders.filter((o) => o.status === "completed");
  const cancelledOrders = orders.filter((o) => o.status === "cancelled");
  const totalCompletedEarnings = completedOrders.reduce(
    (sum, o) => sum + o.earningsNumeric,
    0
  );

  return (
    <View className="flex-1 bg-[#06090F]" style={{ paddingTop: insets.top }}>
      {/* HEADER */}
      <View className="flex-row items-center justify-between border-b border-slate-800 bg-[#090D16] px-5 py-4">
        <TouchableOpacity
          onPress={onBack}
          className="h-10 w-10 items-center justify-center rounded-2xl border border-slate-800 bg-[#111B2A]"
          activeOpacity={0.8}
        >
          <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
        </TouchableOpacity>

        <Text className="text-base font-black text-white">My Delivery Runs</Text>

        <TouchableOpacity
          onPress={() => fetchOrders(true)}
          className="h-10 w-10 items-center justify-center rounded-2xl border border-[#E11D48]/30 bg-[#E11D48]/10"
          activeOpacity={0.8}
        >
          <Ionicons name="refresh-outline" size={20} color="#E11D48" />
        </TouchableOpacity>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => fetchOrders(true)}
            tintColor="#E11D48"
          />
        }
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 16,
          paddingBottom: 40,
        }}
      >
        {/* SUMMARY CARD */}
        <View className="mb-5 rounded-3xl border border-slate-800 bg-[#111B2A] p-5">
          <Text className="mb-1 text-[10px] font-extrabold uppercase tracking-widest text-slate-400">
            Total Earnings (Completed Runs)
          </Text>
          <Text className="mb-4 text-3xl font-black text-emerald-400">
            {formatNaira(totalCompletedEarnings)}
          </Text>

          <View className="flex-row gap-2.5">
            <View className="flex-1 rounded-2xl border border-slate-800 bg-[#090D16] p-3">
              <Text className="text-[10px] font-bold uppercase text-slate-400">
                Active
              </Text>
              <Text className="mt-0.5 text-sm font-black text-sky-400">
                {activeOrders.length} Runs
              </Text>
            </View>

            <View className="flex-1 rounded-2xl border border-slate-800 bg-[#090D16] p-3">
              <Text className="text-[10px] font-bold uppercase text-slate-400">
                Completed
              </Text>
              <Text className="mt-0.5 text-sm font-black text-white">
                {completedOrders.length} Runs
              </Text>
            </View>

            <View className="flex-1 rounded-2xl border border-slate-800 bg-[#090D16] p-3">
              <Text className="text-[10px] font-bold uppercase text-slate-400">
                Cancelled
              </Text>
              <Text className="mt-0.5 text-sm font-black text-rose-400">
                {cancelledOrders.length} Runs
              </Text>
            </View>
          </View>
        </View>

        {loadError && (
          <View className="mb-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3">
            <Text className="text-xs font-bold text-rose-300">{loadError}</Text>
          </View>
        )}

        {/* SEARCH BAR */}
        <View className="mb-4 flex-row items-center gap-3 rounded-2xl border border-slate-800 bg-[#111B2A] px-4 py-3">
          <Ionicons name="search" size={18} color="#64748B" />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search by Order ID or location..."
            placeholderTextColor="#64748B"
            className="flex-1 text-xs font-bold text-white"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery("")}>
              <Ionicons name="close-circle" size={18} color="#64748B" />
            </TouchableOpacity>
          )}
        </View>

        {/* FILTER TABS */}
        <View className="mb-4 flex-row gap-2">
          {(["all", "active", "completed", "cancelled"] as const).map((tab) => (
            <TouchableOpacity
              key={tab}
              onPress={() => setFilter(tab)}
              className={`flex-1 items-center rounded-xl border py-2.5 ${
                filter === tab
                  ? "border-[#E11D48] bg-[#E11D48]/20"
                  : "border-slate-800 bg-[#111B2A]"
              }`}
            >
              <Text
                className={`text-xs font-bold capitalize ${
                  filter === tab ? "text-[#E11D48]" : "text-slate-400"
                }`}
              >
                {tab}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* ORDER LIST */}
        {isLoading && orders.length === 0 ? (
          <View className="items-center justify-center py-16">
            <ActivityIndicator size="large" color="#E11D48" />
            <Text className="mt-3 text-xs font-semibold text-slate-400">
              Loading delivery runs...
            </Text>
          </View>
        ) : filteredOrders.length === 0 ? (
          <View className="items-center py-16">
            <Ionicons name="receipt-outline" size={48} color="#334155" />
            <Text className="mt-3 text-sm font-bold text-slate-400">
              No delivery runs found
            </Text>
          </View>
        ) : (
          filteredOrders.map((order) => (
            <TouchableOpacity
              key={order.id}
              activeOpacity={0.8}
              onPress={() => onSelectOrder(order.raw || order)}
              className="mb-3 rounded-2xl border border-slate-800 bg-[#111B2A] p-4"
            >
              <View className="mb-3 flex-row items-center justify-between">
                <View className="flex-row items-center gap-2">
                  <Text className="text-xs font-black text-white">
                    #{order.id}
                  </Text>
                  <Text className="text-xs text-slate-500">•</Text>
                  <Text className="text-xs text-slate-400">
                    {order.time ? `${order.date}, ${order.time}` : order.date}
                  </Text>
                </View>

                <View
                  className={`rounded-full border px-2.5 py-1 ${
                    order.status === "completed"
                      ? "border-emerald-500/30 bg-emerald-500/10"
                      : order.status === "cancelled"
                      ? "border-rose-500/30 bg-rose-500/10"
                      : "border-sky-500/30 bg-sky-500/10"
                  }`}
                >
                  <Text
                    className={`text-[10px] font-black uppercase ${
                      order.status === "completed"
                        ? "text-emerald-400"
                        : order.status === "cancelled"
                        ? "text-rose-400"
                        : "text-sky-400"
                    }`}
                  >
                    {order.rawStatus || order.status}
                  </Text>
                </View>
              </View>

              <Text className="mb-3 text-xs font-bold text-white">
                {order.packageType}
              </Text>

              {/* CUSTOMER INFORMATION */}
              <View className="mb-3 rounded-xl border border-[#E11D48]/20 bg-[#E11D48]/5 p-3">
                <View className="mb-2 flex-row items-center">
                  <View className="mr-2 h-8 w-8 items-center justify-center rounded-full bg-[#E11D48]/15">
                    <Ionicons name="person-outline" size={16} color="#E11D48" />
                  </View>
                  <View className="flex-1">
                    <Text className="text-[9px] font-extrabold uppercase tracking-widest text-slate-500">
                      Customer
                    </Text>
                    <Text className="text-xs font-bold text-white">
                      {getCustomerInfo(order.raw).name}
                    </Text>
                  </View>
                </View>

                <View className="flex-row items-center">
                  <Ionicons name="call-outline" size={14} color="#94A3B8" />
                  <Text className="ml-2 text-[11px] font-semibold text-slate-300">
                    {getCustomerInfo(order.raw).phone}
                  </Text>
                </View>

                {!!getCustomerInfo(order.raw).email && (
                  <View className="mt-1 flex-row items-center">
                    <Ionicons name="mail-outline" size={14} color="#94A3B8" />
                    <Text className="ml-2 text-[11px] text-slate-400">
                      {getCustomerInfo(order.raw).email}
                    </Text>
                  </View>
                )}
              </View>

              <View className="mb-3 rounded-xl border border-slate-800/80 bg-[#090D16] p-3">
                <View className="mb-2 flex-row items-center">
                  <View className="mr-2.5 h-2.5 w-2.5 rounded-full bg-emerald-500" />
                  <Text
                    className="flex-1 text-[11px] text-slate-300"
                    numberOfLines={1}
                  >
                    {order.pickup}
                  </Text>
                </View>

                <View className="flex-row items-center">
                  <View className="mr-2.5 h-2.5 w-2.5 rounded-full bg-[#E11D48]" />
                  <Text
                    className="flex-1 text-[11px] text-slate-300"
                    numberOfLines={1}
                  >
                    {order.dropoff}
                  </Text>
                </View>
              </View>

              <View className="flex-row items-center justify-between pt-1">
                <Text className="text-xs text-slate-400">
                  {order.status === "active"
                    ? `${order.distance} • Tap to open tracker`
                    : `${order.distance} distance`}
                </Text>
                <Text className="text-base font-black text-emerald-400">
                  {order.earnings}
                </Text>
              </View>
            </TouchableOpacity>
          ))
        )}
      </ScrollView>
    </View>
  );
}
