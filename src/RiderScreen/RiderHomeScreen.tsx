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
  navigation?: any;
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

function normalizeDispatchOrder(
  item: any,
  symbol = "₦"
): IncomingDispatchOrder | null {
  if (!item) return null;
  const orderId = String(
    item.id ?? item.order_id ?? item.reference ?? ""
  ).trim();
  if (!orderId) return null;

  // Match Django Order fields: distance / distance_km (DecimalField often comes as string "4.20")
  const distRaw = item.distance_km ?? item.distance ?? item.total_distance;
  const distNum = parseNumeric(distRaw, -1);
  const distanceLabel =
    distNum > 0
      ? `${distNum.toFixed(1)} km`
      : typeof distRaw === "string" && distRaw.trim() && distNum !== 0
      ? distRaw.trim().toLowerCase().includes("km")
        ? distRaw.trim()
        : `${distRaw.trim()} km`
      : "Nearby";

  // Match Django Order fields: dynamic_earnings, final_earnings, base_earnings
  const payoutCandidate = [
    item.dynamic_earnings,
    item.final_earnings,
    item.base_earnings,
    item.rider_earning,
    item.estimated_earnings,
    item.estimatedEarnings,
    item.fare,
    item.amount,
  ].find((val) => parseNumeric(val, 0) > 0);

  const customerObj =
    item.customer && typeof item.customer === "object" ? item.customer : {};
  const customerFullName = [
    customerObj.first_name,
    customerObj.last_name,
  ]
    .filter(Boolean)
    .join(" ")
    .trim();

  const customerName = String(
    item.customer_name ??
      item.customerName ??
      (customerFullName ||
        customerObj.full_name ||
        customerObj.username ||
        item.pickup_contact_name ||
        "Customer")
  );

  const customerPhone = String(
    item.customer_phone ??
      item.customerPhone ??
      customerObj.phone_number ??
      item.pickup_contact_phone ??
      ""
  );

  return {
    id: orderId,
    pickup: String(item.pickup_address ?? item.pickup ?? "Pickup location"),
    dropoff: String(item.dropoff_address ?? item.dropoff ?? "Dropoff location"),
    distance: distanceLabel,
    estimatedEarnings: formatNairaAmount(payoutCandidate ?? 0, symbol),
    customerName,
    customerPhone,
    packageType: String(
      item.package_type ?? item.packageType ?? "Parcel Delivery"
    ),
    raw: item,
  };
}

export default function RiderHomeScreen({
  navigation,
  walletBalance = 0,
  minimumFloat = 500,
  isFrozen = false,
  currencySymbol = "₦",
  stats,
  onTopUp = () => {},
  onNavigateTab = () => {},
  onSimulateIncomingOrder = () => {},
}: Props) {
  const insets = useSafeAreaInsets();

  const propRuns = stats?.todaysRuns ?? 0;
  const propEarnings = stats?.todaysEarnings ?? 0;
  const propRating = stats?.rating ?? "5.0";

  const [liveBalance, setLiveBalance] = useState<number>(walletBalance);
  const [liveMinFloat, setLiveMinFloat] = useState<number>(minimumFloat);
  const [liveIsFrozen, setLiveIsFrozen] = useState<boolean>(isFrozen);
  const [liveStats, setLiveStats] = useState<RiderStatsSummary>({
    todaysRuns: propRuns,
    todaysEarnings: propEarnings,
    rating: propRating,
  });

  const [isOnline, setIsOnline] = useState(false);
  const [incomingOrder, setIncomingOrder] =
    useState<IncomingDispatchOrder | null>(null);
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
    setLiveStats((prev) => {
      if (
        prev.todaysRuns === propRuns &&
        prev.todaysEarnings === propEarnings &&
        prev.rating === propRating
      ) {
        return prev;
      }
      return {
        todaysRuns: propRuns,
        todaysEarnings: propEarnings,
        rating: propRating,
      };
    });
  }, [propRuns, propEarnings, propRating]);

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
          typeof data.todays_runs === "number"
            ? data.todays_runs
            : prev.todaysRuns,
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

    const unsubscribeFocus = navigation?.addListener?.("focus", () => {
      checkWalletBalance();
    });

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

    return () => {
      unsubscribeFocus?.();
      sub.remove();
    };
  }, [checkWalletBalance, navigation]);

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
      const res = await axiosInstance.get("orders/available/", {
        timeout: 8000,
      });
      const candidate = Array.isArray(res.data)
        ? res.data[0]
        : Array.isArray(res.data?.results)
        ? res.data.results[0]
        : Array.isArray(res.data?.orders)
        ? res.data.orders[0]
        : res.data?.order ?? null;

      if (candidate) {
        console.log("Available order payload:", JSON.stringify(candidate));
      }

      const normalized = normalizeDispatchOrder(candidate, currencySymbol);
      if (normalized && !declinedIdsRef.current.has(normalized.id)) {
        setIncomingOrder(normalized);
      }
    } catch (err: any) {
      const status = err?.response?.status;
      if (status && status !== 204 && status !== 404) {
        console.log(
          "Dispatch poll error:",
          err?.response?.data || err?.message || err
        );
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
      const numericId = Number(acceptedOrder.id);
      if (Number.isInteger(numericId) && numericId > 0) {
        await axiosInstance.post(
          `orders/${numericId}/accept/`,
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

  const handleDeclineOrder = () => {
    if (!incomingOrder) return;
    declinedIdsRef.current.add(incomingOrder.id);
    setIncomingOrder(null);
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
            <Text className="text-xs text-slate-500">Mapbox Token Missing</Text>
          </View>
        )}

        {/* RADAR PULSE OVERLAY ON MAP */}
        {isOnline && !incomingOrder && (
          <View className="pointer-events-none absolute inset-0 items-center justify-center">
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
              className="h-48 w-48 rounded-full border-2 border-[#10B981] bg-[#10B981]/10"
            />

            <View className="absolute h-12 w-12 items-center justify-center rounded-full border border-[#10B981] bg-[#10B981]/20 shadow-2xl">
              <View className="h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-[#E11D48] shadow-lg">
                <Ionicons name="bicycle" size={12} color="#FFFFFF" />
              </View>
            </View>
          </View>
        )}
      </View>

      {/* FLOATING HEADER */}
      <View
        className="absolute left-4 right-4 z-20 rounded-3xl border border-slate-800 bg-[#090D16]/95 p-3 shadow-2xl"
        style={{ top: insets.top + 8 }}
      >
        <View className="mb-3 flex-row items-center justify-between px-1">
          <View className="flex-row items-center gap-2">
            <View className="h-8 w-8 items-center justify-center rounded-xl bg-[#E11D48] shadow-lg">
              <Ionicons name="flash" size={16} color="#FFFFFF" />
            </View>
            <Text className="text-base font-black tracking-tight text-white">
              Coda<Text className="text-[#E11D48]">Express</Text>
              <Text className="ml-1.5 text-[10px] font-bold text-slate-400">
                • Rider
              </Text>
            </Text>
          </View>

          <View className="flex-row items-center gap-2">
            <TouchableOpacity
              onPress={onTopUp}
              className="flex-row items-center gap-1.5 rounded-xl border border-slate-800 bg-[#111B2A] px-3 py-1.5"
              activeOpacity={0.8}
            >
              <Ionicons name="wallet-outline" size={15} color="#10B981" />
              <Text
                className={`text-xs font-black ${
                  canGoOnline ? "text-emerald-400" : "text-amber-400"
                }`}
              >
                {currencySymbol}
                {liveBalance.toLocaleString()}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() =>
                Alert.alert("Notifications", "No new dispatch alerts.")
              }
              className="relative h-8 w-8 items-center justify-center rounded-xl border border-slate-800 bg-[#111B2A]"
              activeOpacity={0.8}
            >
              <Ionicons name="notifications-outline" size={16} color="#FFFFFF" />
              <View className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#E11D48]" />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => onNavigateTab("profile")}
              className="h-8 w-8 items-center justify-center rounded-xl border border-[#E11D48]/40 bg-[#E11D48]/10"
              activeOpacity={0.8}
            >
              <Ionicons name="person" size={15} color="#E11D48" />
            </TouchableOpacity>
          </View>
        </View>

        {/* ONLINE SEARCHING STATUS BADGE */}
        <View className="flex-row items-center justify-between rounded-2xl border border-slate-800 bg-[#111B2A] px-3.5 py-2.5">
          <View className="flex-row items-center gap-2.5">
            <Animated.View
              style={{ opacity: isOnline ? dotPulse : 1 }}
              className={`h-3 w-3 rounded-full ${
                isOnline ? "bg-emerald-500" : "bg-slate-600"
              }`}
            />
            <View>
              <Text className="text-xs font-black text-white">
                {isOnline ? "SEARCHING FOR ORDERS..." : "YOU ARE OFFLINE"}
              </Text>
              <Text className="text-[9px] text-slate-400">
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
        <View className="absolute left-4 right-4 top-48 z-10 items-center">
          <TouchableOpacity
            onPress={triggerSimulatedOrder}
            className="flex-row items-center gap-2 rounded-full border border-[#E11D48]/40 bg-[#090D16]/90 px-4 py-2.5 shadow-xl"
            activeOpacity={0.85}
          >
            <View className="h-2 w-2 rounded-full bg-[#E11D48]" />
            <Text className="text-xs font-bold text-white">
              ⚡ Simulate Incoming Package Request
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* QUICK STATS SHEET */}
      {!incomingOrder && (
        <View
          className="absolute bottom-6 left-4 right-4 flex-row items-center justify-between rounded-3xl border border-slate-800 bg-[#090D16] p-4 shadow-2xl"
          style={{ marginBottom: insets.bottom }}
        >
          <TouchableOpacity
            onPress={() => onNavigateTab("history")}
            className="flex-1 items-center border-r border-slate-800"
          >
            <Text className="text-[10px] font-bold uppercase text-slate-400">
              Today&apos;s Runs
            </Text>
            <Text className="mt-0.5 text-lg font-black text-white">
              {liveStats.todaysRuns}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={onTopUp}
            className="flex-1 items-center border-r border-slate-800"
          >
            <Text className="text-[10px] font-bold uppercase text-slate-400">
              Earnings
            </Text>
            <Text className="mt-0.5 text-lg font-black text-emerald-400">
              {currencySymbol}
              {liveStats.todaysEarnings.toLocaleString()}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => onNavigateTab("profile")}
            className="flex-1 items-center"
          >
            <Text className="text-[10px] font-bold uppercase text-slate-400">
              Rating
            </Text>
            <Text className="mt-0.5 text-lg font-black text-amber-400">
              ★ {liveStats.rating}
            </Text>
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
        <View className="flex-1 justify-end bg-[#030712CC]">
          <View
            className="rounded-t-[32px] border-t border-slate-800 bg-[#090D16] p-5 shadow-2xl"
            style={{ paddingBottom: Math.max(insets.bottom + 10, 20) }}
          >
            <View className="mb-4 h-1.5 w-12 self-center rounded-full bg-slate-700" />

            <View className="mb-4 flex-row items-center justify-between">
              <View className="flex-row items-center gap-2 rounded-full border border-[#E11D48]/30 bg-[#E11D48]/10 px-3 py-1">
                <Ionicons name="time-outline" size={14} color="#E11D48" />
                <Text className="text-xs font-black uppercase text-[#E11D48]">
                  Accept in {timeLeft}s
                </Text>
              </View>

              <Text className="text-2xl font-black text-emerald-400">
                {incomingOrder?.estimatedEarnings}
              </Text>
            </View>

            <View className="mb-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <View
                className="h-full rounded-full bg-[#E11D48]"
                style={{ width: `${(timeLeft / 15) * 100}%` }}
              />
            </View>

            <Text className="mb-1 text-base font-extrabold text-white">
              {incomingOrder?.packageType}
            </Text>
            <Text className="mb-4 text-xs text-slate-400">
              Customer: {incomingOrder?.customerName} •{" "}
              {incomingOrder?.distance}
            </Text>

            <View className="mb-5 rounded-2xl border border-slate-800 bg-[#111B2A] p-4">
              <View className="mb-3 flex-row items-center">
                <View className="mr-3 h-3 w-3 rounded-full bg-emerald-500" />
                <View className="flex-1">
                  <Text className="text-[10px] font-bold uppercase text-slate-400">
                    Pickup
                  </Text>
                  <Text
                    className="text-xs font-bold text-white"
                    numberOfLines={1}
                  >
                    {incomingOrder?.pickup}
                  </Text>
                </View>
              </View>

              <View className="flex-row items-center">
                <View className="mr-3 h-3 w-3 rounded-full bg-[#E11D48]" />
                <View className="flex-1">
                  <Text className="text-[10px] font-bold uppercase text-slate-400">
                    Drop-off
                  </Text>
                  <Text
                    className="text-xs font-bold text-white"
                    numberOfLines={1}
                  >
                    {incomingOrder?.dropoff}
                  </Text>
                </View>
              </View>
            </View>

            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={handleDeclineOrder}
                disabled={isActionSubmitting}
                className="flex-1 items-center rounded-2xl border border-slate-800 bg-slate-900 py-4"
              >
                <Text className="text-sm font-bold text-slate-400">
                  Decline
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleAcceptOrder}
                disabled={isActionSubmitting}
                className="flex-1 items-center rounded-2xl bg-[#E11D48] py-4 shadow-lg"
              >
                <Text className="text-sm font-black text-white">
                  {isActionSubmitting
                    ? "Accepting..."
                    : `Accept Order (${timeLeft}s)`}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
