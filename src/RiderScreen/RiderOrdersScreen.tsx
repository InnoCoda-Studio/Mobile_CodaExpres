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

type Props = {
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
  date: string;
  time: string;
}

const ORDERS_ENDPOINTS = [
  "orders/rider/history/",
  "orders/rider/orders/",
  "orders/",
];

const UNACCEPTED_STATUSES = new Set([
  "pending",
  "searching",
  "unassigned",
  "open",
  "new",
  "awaiting_rider",
]);

function isOrderAcceptedByRider(item: any): boolean {
  if (!item || typeof item !== "object") return false;

  const rawStatus = String(item.status ?? "").trim().toLowerCase();
  if (UNACCEPTED_STATUSES.has(rawStatus)) {
    return false;
  }

  const riderField =
    item.rider ??
    item.rider_id ??
    item.accepted_by ??
    item.driver ??
    item.assigned_rider;

  // If the payload explicitly includes a rider/accepted field and it's null/empty/false, exclude it
  const hasRiderKey =
    "rider" in item ||
    "rider_id" in item ||
    "accepted_by" in item ||
    "driver" in item ||
    "assigned_rider" in item;

  if (hasRiderKey && !riderField) {
    return false;
  }

  // If explicit boolean flag exists
  if (typeof item.is_accepted === "boolean" && !item.is_accepted) {
    return false;
  }

  return true;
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

function formatNaira(amount: number): string {
  return `₦${amount.toLocaleString("en-NG", {
    maximumFractionDigits: 0,
  })}`;
}

function formatDistance(raw: unknown): string {
  if (typeof raw === "number") {
    return raw > 0 ? `${raw.toFixed(1)} km` : "—";
  }
  if (typeof raw === "string" && raw.trim()) {
    const trimmed = raw.trim();
    const num = parseFloat(trimmed.replace(/[^0-9.-]/g, ""));
    if (!Number.isNaN(num) && num > 0) {
      return trimmed.toLowerCase().includes("km")
        ? trimmed
        : `${num.toFixed(1)} km`;
    }
    return trimmed.toLowerCase().includes("km") ? trimmed : "—";
  }
  return "—";
}

function normalizeStatus(
  rawStatus: unknown
): "completed" | "cancelled" | "active" {
  const s = String(rawStatus || "").toLowerCase();
  if (s === "completed" || s === "delivered") return "completed";
  if (s === "cancelled" || s === "canceled" || s === "failed") return "cancelled";
  return "active";
}

function mapApiOrder(item: any): OrderItem {
  const earned = parseAmount(
    item?.final_earnings ??
      item?.dynamic_earnings ??
      item?.base_earnings ??
      item?.rider_earning ??
      item?.earnings ??
      item?.payout ??
      item?.total_amount ??
      0
  );

  const distVal = item?.distance_km ?? item?.distance ?? item?.total_distance;
  const distanceLabel = formatDistance(distVal);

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

  return {
    id: String(item?.reference || item?.order_code || item?.id || "CDX-000"),
    pickup: String(item?.pickup_address || item?.pickup || "Pickup location"),
    dropoff: String(item?.dropoff_address || item?.dropoff || "Dropoff location"),
    distance: distanceLabel,
    earnings: formatNaira(earned),
    earningsNumeric: earned,
    packageType: String(
      item?.package_type || item?.packageType || "Parcel Delivery"
    ),
    status: normalizeStatus(item?.status),
    date: dateStr || "Recent",
    time: timeStr,
  };
}


export default function RiderOrdersScreen({
  onBack = () => {},
  onSelectOrder = () => {},
}: Props) {
  const insets = useSafeAreaInsets();
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [filter, setFilter] = useState<"all" | "completed" | "cancelled">("all");
  const [searchQuery, setSearchQuery] = useState("");

  const fetchOrders = useCallback(async (pullRefresh = false) => {
    if (pullRefresh) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }

    try {
      let resolvedOrders: OrderItem[] | null = null;

      for (const path of ORDERS_ENDPOINTS) {
        try {
          const res = await axiosInstance.get(path, { timeout: 10000 });
          const rawList = Array.isArray(res.data)
            ? res.data
            : Array.isArray(res.data?.results)
            ? res.data.results
            : Array.isArray(res.data?.orders)
            ? res.data.orders
            : [];

          resolvedOrders = rawList
            .filter(isOrderAcceptedByRider)
            .map(mapApiOrder);
          break;
        } catch (err: any) {
          const status = err?.response?.status;
          if (status === 404) {
            continue;
          }
          throw err;
        }
      }

      setOrders(resolvedOrders ?? []);
    } catch (err: any) {
      console.log(
        "Failed to load rider orders:",
        err?.response?.data || err?.message || err
      );
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchOrders(false);
  }, [fetchOrders]);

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

  const completedOrders = orders.filter((o) => o.status === "completed");
  const cancelledOrders = orders.filter((o) => o.status === "cancelled");
  const totalCompletedEarnings = completedOrders.reduce(
    (sum, o) => sum + o.earningsNumeric,
    0
  );

  return (
    <View className="flex-1 bg-[#06090F]" style={{ paddingTop: insets.top }}>
      {/* HEADER */}
      <View className="flex-row items-center justify-between px-5 py-4 bg-[#090D16] border-b border-slate-800">
        <TouchableOpacity
          onPress={onBack}
          className="w-10 h-10 rounded-2xl bg-[#111B2A] border border-slate-800 items-center justify-center"
          activeOpacity={0.8}
        >
          <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
        </TouchableOpacity>

        <Text className="text-white text-base font-black">My Delivery Runs</Text>

        <TouchableOpacity
          onPress={() => fetchOrders(true)}
          className="w-10 h-10 rounded-2xl bg-[#E11D48]/10 border border-[#E11D48]/30 items-center justify-center"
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
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 40 }}
      >
        {/* SUMMARY CARD */}
        <View className="bg-[#111B2A] border border-slate-800 rounded-3xl p-5 mb-5 shadow-2xl">
          <Text className="text-slate-400 text-[10px] font-extrabold uppercase tracking-widest mb-1">
            Total Earnings (Completed Runs)
          </Text>
          <Text className="text-emerald-400 text-3xl font-black mb-4">
            {formatNaira(totalCompletedEarnings)}
          </Text>

          <View className="flex-row gap-3">
            <View className="flex-1 bg-[#090D16] border border-slate-800 p-3.5 rounded-2xl">
              <Text className="text-slate-400 text-[10px] font-bold uppercase">Completed</Text>
              <Text className="text-white text-base font-black mt-0.5">
                {completedOrders.length} Runs
              </Text>
            </View>

            <View className="flex-1 bg-[#090D16] border border-slate-800 p-3.5 rounded-2xl">
              <Text className="text-slate-400 text-[10px] font-bold uppercase">Cancelled</Text>
              <Text className="text-rose-400 text-base font-black mt-0.5">
                {cancelledOrders.length} Runs
              </Text>
            </View>
          </View>
        </View>

        {/* SEARCH BAR */}
        <View className="bg-[#111B2A] border border-slate-800 rounded-2xl px-4 py-3 mb-4 flex-row items-center gap-3">
          <Ionicons name="search" size={18} color="#64748B" />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search by Order ID or location..."
            placeholderTextColor="#64748B"
            className="flex-1 text-white text-xs font-bold"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery("")}>
              <Ionicons name="close-circle" size={18} color="#64748B" />
            </TouchableOpacity>
          )}
        </View>

        {/* FILTER TABS */}
        <View className="flex-row gap-2 mb-4">
          {(["all", "completed", "cancelled"] as const).map((tab) => (
            <TouchableOpacity
              key={tab}
              onPress={() => setFilter(tab)}
              className={`flex-1 py-2.5 rounded-xl border items-center ${
                filter === tab
                  ? "bg-[#E11D48]/20 border-[#E11D48]"
                  : "bg-[#111B2A] border-slate-800"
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
          <View className="py-16 items-center justify-center">
            <ActivityIndicator size="large" color="#E11D48" />
            <Text className="text-slate-400 text-xs font-semibold mt-3">
              Loading delivery runs...
            </Text>
          </View>
        ) : filteredOrders.length === 0 ? (
          <View className="py-16 items-center">
            <Ionicons name="receipt-outline" size={48} color="#334155" />
            <Text className="text-slate-400 text-sm font-bold mt-3">
              No delivery runs found
            </Text>
          </View>
        ) : (
          filteredOrders.map((order) => (
            <TouchableOpacity
              key={order.id}
              activeOpacity={0.8}
              onPress={() => onSelectOrder(order)}
              className="bg-[#111B2A] border border-slate-800 rounded-2xl p-4 mb-3"
            >
              <View className="flex-row items-center justify-between mb-3">
                <View className="flex-row items-center gap-2">
                  <Text className="text-white text-xs font-black">#{order.id}</Text>
                  <Text className="text-slate-500 text-xs">•</Text>
                  <Text className="text-slate-400 text-xs">
                    {order.time ? `${order.date}, ${order.time}` : order.date}
                  </Text>
                </View>

                <View
                  className={`px-2.5 py-1 rounded-full border ${
                    order.status === "completed"
                      ? "bg-emerald-500/10 border-emerald-500/30"
                      : order.status === "cancelled"
                      ? "bg-rose-500/10 border-rose-500/30"
                      : "bg-sky-500/10 border-sky-500/30"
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
                    {order.status}
                  </Text>
                </View>
              </View>

              <Text className="text-white text-xs font-bold mb-3">{order.packageType}</Text>

              <View className="bg-[#090D16] border border-slate-800/80 rounded-xl p-3 mb-3">
                <View className="flex-row items-center mb-2">
                  <View className="w-2.5 h-2.5 rounded-full bg-emerald-500 mr-2.5" />
                  <Text className="text-slate-300 text-[11px] flex-1" numberOfLines={1}>
                    {order.pickup}
                  </Text>
                </View>

                <View className="flex-row items-center">
                  <View className="w-2.5 h-2.5 rounded-full bg-[#E11D48] mr-2.5" />
                  <Text className="text-slate-300 text-[11px] flex-1" numberOfLines={1}>
                    {order.dropoff}
                  </Text>
                </View>
              </View>

              <View className="flex-row items-center justify-between pt-1">
                <Text className="text-slate-400 text-xs">{order.distance} distance</Text>
                <Text className="text-emerald-400 text-base font-black">{order.earnings}</Text>
              </View>
            </TouchableOpacity>
          ))
        )}
      </ScrollView>
    </View>
  );
}
