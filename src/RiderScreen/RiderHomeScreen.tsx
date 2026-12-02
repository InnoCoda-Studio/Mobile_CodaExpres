import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Switch,
  Modal,
  Alert,
  Animated,
  Easing,
  AppState,
} from "react-native";
import Mapbox from "@rnmapbox/maps";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import axiosInstance from "../api/client";

const token = process.env.EXPO_PUBLIC_MAPBOX_TOKEN;
if (token) Mapbox.setAccessToken(token);

export interface RiderStatsSummary {
  todaysRuns: number;
  todaysEarnings: number;
  rating: string;
}

export interface IncomingDispatchOrder {
  id: string;
  pickup: string;
  dropoff: string;
  distance: string;
  estimatedEarnings: string;
  customerName: string;
  customerPhone: string;
  packageType: string;
  raw?: any;
}

type Props = {
  walletBalance?: number;
  minimumFloat?: number;
  isFrozen?: boolean;
  currencySymbol?: string;
  stats?: RiderStatsSummary;
  onTopUp?: () => void;
  onNavigateTab?: (tab: string) => void;
  onSimulateIncomingOrder?: (order?: IncomingDispatchOrder) => void;
};

function parseNumeric(val: unknown, fallback = 0): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : fallback;
  if (typeof val === "string") {
    const cleaned = parseFloat(val.replace(/[^\d.-]/g, ""));
    return Number.isNaN(cleaned) ? fallback : cleaned;
  }
  return fallback;
}

function formatNairaAmount(raw: unknown, symbol = "₦"): string {
  const num = parseNumeric(raw, 0);
  return `${symbol}${num.toLocaleString("en-NG", {
    maximumFractionDigits: 0,
  })}`;
}

function normalizeDispatchOrder(item: any, symbol = "₦"): IncomingDispatchOrder | null {
  if (!item) return null;
  const orderId = String(item.id ?? item.order_id ?? item.reference ?? "").trim();
  if (!orderId) return null;

  const distRaw = item.distance_km ?? item.distance;
  const distanceLabel =
    typeof distRaw === "number"
      ? `${distRaw.toFixed(1)} km`
      : distRaw
      ? String(distRaw)
      : "—";

  const payoutRaw =
    item.rider_earning ??
    item.estimated_earnings ??
    item.estimatedEarnings ??
    item.fare ??
    0;

  return {
    id: orderId,
    pickup: String(item.pickup_address ?? item.pickup ?? "Pickup location"),
    dropoff: String(item.dropoff_address ?? item.dropoff ?? "Dropoff location"),
    distance: distanceLabel,
    estimatedEarnings: formatNairaAmount(payoutRaw, symbol),
    customerName: String(item.customer_name ?? item.customerName ?? "Customer"),
    customerPhone: String(item.customer_phone ?? item.customerPhone ?? ""),
    packageType: String(item.package_type ?? item.packageType ?? "Parcel Delivery"),
    raw: item,
  };
}

export default function RiderHomeScreen({
  walletBalance = 0,
  minimumFloat = 500,
  isFrozen = false,
  currencySymbol = "₦",
  stats = {
    todaysRuns: 0,
    todaysEarnings: 0,
    rating: "5.0",
  },
  onTopUp = () => {},
  onNavigateTab = () => {},
  onSimulateIncomingOrder = () => {},
}: Props) {
  const insets = useSafeAreaInsets();

  const [liveBalance, setLiveBalance] = useState<number>(walletBalance);
  const [liveMinFloat, setLiveMinFloat] = useState<number>(minimumFloat);
  const [liveIsFrozen, setLiveIsFrozen] = useState<boolean>(isFrozen);
  const [liveStats, setLiveStats] = useState<RiderStatsSummary>(stats);

  const [isOnline, setIsOnline] = useState(false);
  const [incomingOrder, setIncomingOrder] = useState<IncomingDispatchOrder | null>(null);
  const [timeLeft, setTimeLeft] = useState(15);
  const [isActionSubmitting, setIsActionSubmitting] = useState(false);

  const pulseAnim = useRef(new Animated.Value(0)).current;
  const dotPulse = useRef(new Animated.Value(1)).current;
  const pollingBusyRef = useRef(false);
  const walletBusyRef = useRef(false);
  const appStateRef = useRef(AppState.currentState);
  const declinedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setLiveBalance(walletBalance);
  }, [walletBalance]);

  useEffect(() => {
    setLiveMinFloat(minimumFloat);
  }, [minimumFloat]);

  useEffect(() => {
    setLiveIsFrozen(isFrozen);
  }, [isFrozen]);

  useEffect(() => {
    setLiveStats(stats);
  }, [stats]);

  const checkWalletBalance = useCallback(async () => {
    if (walletBusyRef.current) return;
    walletBusyRef.current = true;

    try {
      const res = await axiosInstance.get("orders/wallet/", { timeout: 10000 });
      const data = res.data || {};

      if (data.balance !== undefined && data.balance !== null) {
        setLiveBalance(parseNumeric(data.balance, 0));
      }
      if (data.minimum_float !== undefined && data.minimum_float !== null) {
        setLiveMinFloat(parseNumeric(data.minimum_float, 500));
      }
      if (typeof data.is_frozen === "boolean") {
        setLiveIsFrozen(data.is_frozen);
      }

      setLiveStats((prev) => ({
        todaysRuns:
          typeof data.todays_runs === "number" ? data.todays_runs : prev.todaysRuns,
        todaysEarnings:
          data.todays_earnings !== undefined
            ? parseNumeric(data.todays_earnings, prev.todaysEarnings)
            : prev.todaysEarnings,
        rating:
          data.rating !== undefined && data.rating !== null
            ? String(data.rating)
            : prev.rating,
      }));
    } catch (err: any) {
      console.log(
        "Failed to check rider wallet balance:",
        err?.response?.data || err?.message || err
      );
    } finally {
      walletBusyRef.current = false;
    }
  }, []);

  useEffect(() => {
    checkWalletBalance();

    const sub = AppState.addEventListener("change", (nextState) => {
      const prev = appStateRef.current;
      appStateRef.current = nextState;

      if (
        (prev === "background" || prev === "inactive") &&
        nextState === "active"
      ) {
        checkWalletBalance();
      }
    });

    return () => sub.remove();
  }, [checkWalletBalance]);

  const canGoOnline = !liveIsFrozen && liveBalance >= liveMinFloat;

  useEffect(() => {
    if (isOnline) {
      const radarLoop = Animated.loop(
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 2500,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        })
      );

      const dotLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(dotPulse, {
            toValue: 0.3,
            duration: 800,
            useNativeDriver: true,
          }),
          Animated.timing(dotPulse, {
            toValue: 1,
            duration: 800,
            useNativeDriver: true,
          }),
        ])
      );

      radarLoop.start();
      dotLoop.start();

      return () => {
        radarLoop.stop();
        dotLoop.stop();
      };
    }

    setIncomingOrder(null);
    pulseAnim.setValue(0);
    dotPulse.setValue(1);
  }, [isOnline, dotPulse, pulseAnim]);

  const pollIncomingOrders = useCallback(async () => {
    if (!isOnline || incomingOrder || pollingBusyRef.current) return;
    pollingBusyRef.current = true;

    try {
      const res = await axiosInstance.get("orders/rider/dispatch/pending/", {
        timeout: 8000,
      });
      const candidate = Array.isArray(res.data)
        ? res.data[0]
        : Array.isArray(res.data?.results)
        ? res.data.results[0]
        : res.data?.order ?? res.data;

      const normalized = normalizeDispatchOrder(candidate, currencySymbol);
      if (normalized && !declinedIdsRef.current.has(normalized.id)) {
        setIncomingOrder(normalized);
      }
    } catch (err: any) {
      const status = err?.response?.status;
      if (status && status !== 204 && status !== 404) {
        console.log("Dispatch poll error:", err?.response?.data || err?.message || err);
      }
    } finally {
      pollingBusyRef.current = false;
    }
  }, [currencySymbol, incomingOrder, isOnline]);

  useEffect(() => {
    if (!isOnline || incomingOrder) return;

    pollIncomingOrders();
    const interval = setInterval(pollIncomingOrders, 5000);
    return () => clearInterval(interval);
  }, [incomingOrder, isOnline, pollIncomingOrders]);

  useEffect(() => {
    if (!incomingOrder) return;

    setTimeLeft(15);
    const countdown = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(countdown);
          declinedIdsRef.current.add(incomingOrder.id);
          setIncomingOrder(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(countdown);
  }, [incomingOrder]);

  const handleToggleOnline = useCallback(
    async (nextValue: boolean) => {
      if (!nextValue) {
        setIsOnline(false);
        return;
      }

      await checkWalletBalance();
      const readyNow = !liveIsFrozen && liveBalance >= liveMinFloat;

      if (!readyNow) {
        Alert.alert(
          liveIsFrozen ? "Wallet Frozen" : "Low Wallet Float",
          liveIsFrozen
            ? "Your rider wallet is currently frozen. Check your wallet or contact support."
            : `Your balance is ${currencySymbol}${liveBalance.toLocaleString()}. Keep at least ${currencySymbol}${liveMinFloat.toLocaleString()} to go online.`,
          [
            { text: "Later", style: "cancel" },
            { text: "Top Up Now", onPress: onTopUp },
          ]
        );
        return;
      }

      setIsOnline(true);
    },
    [
      checkWalletBalance,
      currencySymbol,
      liveBalance,
      liveIsFrozen,
      liveMinFloat,
      onTopUp,
    ]
  );

  const triggerSimulatedOrder = useCallback(() => {
    setIncomingOrder({
      id: "CDX-94821",
      pickup: "Bola Matanmi St, Lekki Phase 1",
      dropoff: "Royal Garden Estate, Ajah",
      distance: "4.2 km",
      estimatedEarnings: `${currencySymbol}2,600`,
      customerName: "Paul O.",
      customerPhone: "+2348031234567",
      packageType: "Documents & Laptop Box",
    });
  }, [currencySymbol]);

  const handleAcceptOrder = async () => {
    if (!incomingOrder || isActionSubmitting) return;
    const acceptedOrder = { ...incomingOrder };
    setIsActionSubmitting(true);

    try {
      if (!acceptedOrder.id.startsWith("CDX-94821")) {
        await axiosInstance.post(
          `orders/${acceptedOrder.id}/accept/`,
          {},
          { timeout: 10000 }
        );
      }
      setIncomingOrder(null);
      onSimulateIncomingOrder(acceptedOrder);
    } catch (err: any) {
      const msg =
        err?.response?.data?.error ||
        err?.response?.data?.detail ||
        "Could not accept order. It may have been assigned to another rider.";
      Alert.alert("Order Unavailable", msg);
      setIncomingOrder(null);
    } finally {
      setIsActionSubmitting(false);
    }
  };

  const handleDeclineOrder = async () => {
    if (!incomingOrder) return;
    const currentId = incomingOrder.id;
    declinedIdsRef.current.add(currentId);
    setIncomingOrder(null);

    if (!currentId.startsWith("CDX-94821")) {
      try {
        await axiosInstance.post(`orders/${currentId}/decline/`, {}, { timeout: 8000 });
      } catch (err) {
        console.log("Decline sync error:", err);
      }
    }
  };

  return (
    <View className="flex-1 bg-[#06090F]">
      {/* MAPBOX MAP & SEARCHING RADAR OVERLAY */}
      <View className="absolute inset-0 bg-[#0B101D]">
        {token ? (
          <Mapbox.MapView
            style={{ flex: 1 }}
            styleURL={Mapbox.StyleURL.Dark}
            scaleBarEnabled={false}
            logoEnabled={false}
            attributionEnabled={false}
          >
            <Mapbox.Camera
              defaultSettings={{
                centerCoordinate: [3.505, 6.4698],
                zoomLevel: 13,
              }}
            />
          </Mapbox.MapView>
        ) : (
          <View className="flex-1 items-center justify-center">
            <Text className="text-slate-500 text-xs">Mapbox Token Missing</Text>
          </View>
        )}

        {/* RADAR PULSE OVERLAY ON MAP */}
        {isOnline && !incomingOrder && (
          <View className="absolute inset-0 items-center justify-center pointer-events-none">
            <Animated.View
              style={{
                transform: [
                  {
                    scale: pulseAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.6, 2.5],
                    }),
                  },
                ],
                opacity: pulseAnim.interpolate({
                  inputRange: [0, 0.7, 1],
                  outputRange: [0.6, 0.3, 0],
                }),
              }}
              className="w-48 h-48 rounded-full border-2 border-[#10B981] bg-[#10B981]/10"
            />

            <View className="w-12 h-12 rounded-full bg-[#10B981]/20 border border-[#10B981] items-center justify-center shadow-2xl absolute">
              <View className="w-6 h-6 rounded-full bg-[#E11D48] items-center justify-center border-2 border-white shadow-lg">
                <Ionicons name="bicycle" size={12} color="#FFFFFF" />
              </View>
            </View>
          </View>
        )}
      </View>

      {/* FLOATING HEADER */}
      <View
        className="absolute left-4 right-4 z-20 bg-[#090D16]/95 border border-slate-800 p-3 rounded-3xl shadow-2xl"
        style={{ top: insets.top + 8 }}
      >
        <View className="flex-row items-center justify-between mb-3 px-1">
          <View className="flex-row items-center gap-2">
            <View className="w-8 h-8 rounded-xl bg-[#E11D48] items-center justify-center shadow-lg">
              <Ionicons name="flash" size={16} color="#FFFFFF" />
            </View>
            <Text className="text-white text-base font-black tracking-tight">
              Coda<Text className="text-[#E11D48]">Express</Text>
              <Text className="text-slate-400 text-[10px] font-bold ml-1.5">• Rider</Text>
            </Text>
          </View>

          <View className="flex-row items-center gap-2">
            <TouchableOpacity
              onPress={onTopUp}
              className="bg-[#111B2A] border border-slate-800 px-3 py-1.5 rounded-xl flex-row items-center gap-1.5"
              activeOpacity={0.8}
            >
              <Ionicons name="wallet-outline" size={15} color="#10B981" />
              <Text
                className={`text-xs font-black ${
                  canGoOnline ? "text-emerald-400" : "text-amber-400"
                }`}
              >
                {currencySymbol}{liveBalance.toLocaleString()}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => Alert.alert("Notifications", "No new dispatch alerts.")}
              className="w-8 h-8 rounded-xl bg-[#111B2A] border border-slate-800 items-center justify-center relative"
              activeOpacity={0.8}
            >
              <Ionicons name="notifications-outline" size={16} color="#FFFFFF" />
              <View className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#E11D48]" />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => onNavigateTab("profile")}
              className="w-8 h-8 rounded-xl bg-[#E11D48]/10 border border-[#E11D48]/40 items-center justify-center"
              activeOpacity={0.8}
            >
              <Ionicons name="person" size={15} color="#E11D48" />
            </TouchableOpacity>
          </View>
        </View>

        {/* ONLINE SEARCHING STATUS BADGE */}
        <View className="flex-row items-center justify-between bg-[#111B2A] border border-slate-800 px-3.5 py-2.5 rounded-2xl">
          <View className="flex-row items-center gap-2.5">
            <Animated.View
              style={{ opacity: isOnline ? dotPulse : 1 }}
              className={`w-3 h-3 rounded-full ${isOnline ? "bg-emerald-500" : "bg-slate-600"}`}
            />
            <View>
              <Text className="text-white text-xs font-black">
                {isOnline ? "SEARCHING FOR ORDERS..." : "YOU ARE OFFLINE"}
              </Text>
              <Text className="text-slate-400 text-[9px]">
                {isOnline
                  ? "Radar active • Stay in demand areas"
                  : canGoOnline
                  ? "Go online to start receiving package requests"
                  : `Min float ${currencySymbol}${liveMinFloat.toLocaleString()} needed to go online`}
              </Text>
            </View>
          </View>

          <Switch
            value={isOnline}
            onValueChange={handleToggleOnline}
            trackColor={{ false: "#1E293B", true: "#10B981" }}
            thumbColor={isOnline ? "#FFFFFF" : "#94A3B8"}
          />
        </View>
      </View>

      {/* TEST TRIGGER BUTTON */}
      {isOnline && !incomingOrder && (
        <View className="absolute top-48 left-4 right-4 z-10 items-center">
          <TouchableOpacity
            onPress={triggerSimulatedOrder}
            className="bg-[#090D16]/90 border border-[#E11D48]/40 px-4 py-2.5 rounded-full flex-row items-center gap-2 shadow-xl"
            activeOpacity={0.85}
          >
            <View className="w-2 h-2 rounded-full bg-[#E11D48]" />
            <Text className="text-white text-xs font-bold">
              ⚡ Simulate Incoming Package Request
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* QUICK STATS SHEET */}
      {!incomingOrder && (
        <View
          className="absolute bottom-6 left-4 right-4 bg-[#090D16] border border-slate-800 p-4 rounded-3xl shadow-2xl flex-row justify-between items-center"
          style={{ marginBottom: insets.bottom }}
        >
          <TouchableOpacity
            onPress={() => onNavigateTab("history")}
            className="flex-1 items-center border-r border-slate-800"
          >
            <Text className="text-slate-400 text-[10px] uppercase font-bold">Today's Runs</Text>
            <Text className="text-white text-lg font-black mt-0.5">{liveStats.todaysRuns}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={onTopUp}
            className="flex-1 items-center border-r border-slate-800"
          >
            <Text className="text-slate-400 text-[10px] uppercase font-bold">Earnings</Text>
            <Text className="text-emerald-400 text-lg font-black mt-0.5">
              {currencySymbol}{liveStats.todaysEarnings.toLocaleString()}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => onNavigateTab("profile")}
            className="flex-1 items-center"
          >
            <Text className="text-slate-400 text-[10px] uppercase font-bold">Rating</Text>
            <Text className="text-amber-400 text-lg font-black mt-0.5">★ {liveStats.rating}</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* INCOMING REQUEST MODAL */}
      <Modal
        visible={!!incomingOrder}
        animationType="slide"
        transparent
        onRequestClose={handleDeclineOrder}
      >
        <View className="flex-1 bg-[#030712CC] justify-end">
          <View
            className="bg-[#090D16] rounded-t-[32px] border-t border-slate-800 p-5 shadow-2xl"
            style={{ paddingBottom: Math.max(insets.bottom + 10, 20) }}
          >
            <View className="w-12 h-1.5 rounded-full bg-slate-700 self-center mb-4" />

            <View className="flex-row items-center justify-between mb-4">
              <View className="bg-[#E11D48]/10 border border-[#E11D48]/30 px-3 py-1 rounded-full flex-row items-center gap-2">
                <Ionicons name="time-outline" size={14} color="#E11D48" />
                <Text className="text-[#E11D48] text-xs font-black uppercase">
                  Accept in {timeLeft}s
                </Text>
              </View>

              <Text className="text-emerald-400 text-2xl font-black">
                {incomingOrder?.estimatedEarnings}
              </Text>
            </View>

            <View className="w-full h-1.5 bg-slate-800 rounded-full mb-4 overflow-hidden">
              <View
                className="h-full bg-[#E11D48] rounded-full"
                style={{ width: `${(timeLeft / 15) * 100}%` }}
              />
            </View>

            <Text className="text-white text-base font-extrabold mb-1">
              {incomingOrder?.packageType}
            </Text>
            <Text className="text-slate-400 text-xs mb-4">
              Customer: {incomingOrder?.customerName} • {incomingOrder?.distance} away
            </Text>

            <View className="bg-[#111B2A] border border-slate-800 rounded-2xl p-4 mb-5">
              <View className="flex-row items-center mb-3">
                <View className="w-3 h-3 rounded-full bg-emerald-500 mr-3" />
                <View className="flex-1">
                  <Text className="text-slate-400 text-[10px] uppercase font-bold">Pickup</Text>
                  <Text className="text-white text-xs font-bold" numberOfLines={1}>
                    {incomingOrder?.pickup}
                  </Text>
                </View>
              </View>

              <View className="flex-row items-center">
                <View className="w-3 h-3 rounded-full bg-[#E11D48] mr-3" />
                <View className="flex-1">
                  <Text className="text-slate-400 text-[10px] uppercase font-bold">
                    Drop-off
                  </Text>
                  <Text className="text-white text-xs font-bold" numberOfLines={1}>
                    {incomingOrder?.dropoff}
                  </Text>
                </View>
              </View>
            </View>

            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={handleDeclineOrder}
                disabled={isActionSubmitting}
                className="flex-1 bg-slate-900 border border-slate-800 py-4 rounded-2xl items-center"
              >
                <Text className="text-slate-400 font-bold text-sm">Decline</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleAcceptOrder}
                disabled={isActionSubmitting}
                className="flex-1 bg-[#E11D48] py-4 rounded-2xl items-center shadow-lg"
              >
                <Text className="text-white font-black text-sm">
                  {isActionSubmitting ? "Accepting..." : `Accept Order (${timeLeft}s)`}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}