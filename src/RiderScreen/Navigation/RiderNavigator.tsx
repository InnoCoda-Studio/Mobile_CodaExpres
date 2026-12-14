import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  Alert,
  ActivityIndicator,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import NetInfo from "@react-native-community/netinfo";
import { Ionicons } from "@expo/vector-icons";
import axiosInstance from "../api/client";

import RiderHomeScreen from "../RiderScreen/RiderHomeScreen";
import ActiveOrderTrackerScreen from "../RiderScreen/ActiveOrderTrackerScreen";
import WalletScreen from "../RiderScreen/WalletScreen";
import RiderProfileScreen from "../RiderScreen/RiderProfileScreen";
import RiderOrdersScreen from "../RiderScreen/RiderOrdersScreen";
import OfflineNotice from "../OfflineNotice";

type RiderRoute = "home" | "wallet" | "history" | "profile" | "active_order";

type Props = {
  onSwitchToCustomer?: () => void;
  onLogout?: () => void;
};

const ACTIVE_BACKEND_STATUSES = [
  "ACTIVE",
  "ACCEPTED",
  "ASSIGNED",
  "ARRIVED",
  "ARRIVED_PICKUP",
  "PICKED_UP",
  "IN_TRANSIT",
  "ARRIVED_DROPOFF",
];

function normalizeVehicleType(rawType: unknown): "BICYCLE" | "MOTORCYCLE" | "CAR" {
  const v = String(rawType || "").trim().toUpperCase();
  if (v === "BICYCLE" || v === "BIKE" || v === "CYCLE" || v === "E_BIKE" || v === "E-BIKE") {
    return "BICYCLE";
  }
  if (v === "CAR" || v === "VEHICLE" || v === "VAN") {
    return "CAR";
  }
  return "MOTORCYCLE";
}

function parseAmount(raw: unknown): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  if (typeof raw === "string") {
    const num = parseFloat(raw.replace(/[^0-9.-]/g, ""));
    return Number.isNaN(num) ? 0 : num;
  }
  return 0;
}

function formatNaira(amount: number): string {
  return `₦${Math.round(amount).toLocaleString("en-NG")}`;
}

function buildTrackerOrderPayload(orderPayload: any) {
  if (!orderPayload || typeof orderPayload !== "object") return null;

  const raw =
    orderPayload.raw && typeof orderPayload.raw === "object"
      ? { ...orderPayload, ...orderPayload.raw }
      : { ...orderPayload };

  const custObj =
    raw.customer && typeof raw.customer === "object" ? raw.customer : {};
  const fullCustomerName = [custObj.first_name, custObj.last_name]
    .filter(Boolean)
    .join(" ")
    .trim();

  const customerName =
    orderPayload.customerName ||
    raw.customer_name ||
    raw.pickup_contact_name ||
    fullCustomerName ||
    custObj.full_name ||
    custObj.username ||
    "Customer";

  const customerPhone =
    orderPayload.customerPhone ||
    raw.customer_phone ||
    raw.pickup_contact_phone ||
    custObj.phone_number ||
    "";

  const receiverName =
    orderPayload.receiverName ||
    raw.dropoff_contact_name ||
    raw.receiver_name ||
    customerName;

  const receiverPhone =
    orderPayload.receiverPhone ||
    raw.dropoff_contact_phone ||
    raw.receiver_phone ||
    customerPhone;

  const pickup =
    orderPayload.pickup || raw.pickup_address || "Pickup location";
  const dropoff =
    orderPayload.dropoff || raw.dropoff_address || "Dropoff location";

  const earningsCandidate =
    orderPayload.estimatedEarnings ||
    orderPayload.earnings ||
    raw.final_earnings ||
    raw.dynamic_earnings ||
    raw.base_earnings ||
    raw.estimated_earnings;

  const mergedRaw = {
    ...raw,
    customer_name: customerName,
    customer_phone: customerPhone,
    dropoff_contact_name: receiverName,
    dropoff_contact_phone: receiverPhone,
  };

  return {
    ...orderPayload,
    id: orderPayload.id ?? raw.id,
    pickup,
    dropoff,
    distance: orderPayload.distance ?? raw.distance ?? "",
    estimatedEarnings: earningsCandidate,
    earnings: earningsCandidate,
    customerName,
    customerPhone,
    receiverName,
    receiverPhone,
    packageType:
      orderPayload.packageType || raw.package_type || "Parcel Delivery",
    vehicleType: normalizeVehicleType(
      orderPayload.vehicleType ||
        raw.required_vehicle ||
        raw.vehicle_type ||
        "BICYCLE"
    ),
    status: orderPayload.status || raw.status || "ACCEPTED",
    raw: mergedRaw,
  };
}

function extractActiveOrderFromResponse(data: any): any | null {
  if (!data) return null;
  if (data.active_order && typeof data.active_order === "object") {
    return data.active_order;
  }
  if (data.order && typeof data.order === "object") {
    return data.order;
  }
  if (Array.isArray(data.orders) && data.orders.length > 0) {
    return data.orders[0];
  }
  if (Array.isArray(data.results) && data.results.length > 0) {
    return data.results[0];
  }
  if (Array.isArray(data) && data.length > 0) {
    return data[0];
  }
  if (data.id) {
    return data;
  }
  return null;
}

function extractAvailableOrders(data: any): any[] {
  if (!data) return [];
  if (Array.isArray(data)) return data;
  if (Array.isArray(data.results)) return data.results;
  if (Array.isArray(data.orders)) return data.orders;
  if (data.order && typeof data.order === "object") return [data.order];
  return [];
}

export default function RiderNavigator({
  onSwitchToCustomer = () => {},
  onLogout = () => {},
}: Props) {
  const [currentRoute, setCurrentRoute] = useState<RiderRoute>("home");
  const [activeOrderData, setActiveOrderData] = useState<any>(null);
  const [isConnected, setIsConnected] = useState(true);
  const [riderVehicleType, setRiderVehicleType] = useState<
    "BICYCLE" | "MOTORCYCLE" | "CAR"
  >("BICYCLE");

  // Global incoming order dispatch modal (works even on Profile/Wallet/History)
  const [incomingOrder, setIncomingOrder] = useState<any>(null);
  const [isAcceptingIncoming, setIsAcceptingIncoming] = useState(false);
  const dismissedOrderIdsRef = useRef<Set<string>>(new Set());

  const hasLockedActiveOrder = Boolean(activeOrderData?.id);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      const online = Boolean(
        state.isConnected && state.isInternetReachable !== false
      );
      setIsConnected(online);
    });

    return () => unsubscribe();
  }, []);

  // Load rider profile vehicle type so bicycle vs motorcycle is accurate everywhere
  useEffect(() => {
    let active = true;
    axiosInstance
      .get("auth/users/me/", { timeout: 8000 })
      .then((res) => {
        if (!active) return;
        const u = res.data || {};
        const rp = u.rider_profile || u.profile || {};
        const foundVehicle =
          rp.vehicle_type ||
          u.vehicle_type ||
          rp.vehicle ||
          u.vehicle ||
          null;
        if (foundVehicle) {
          setRiderVehicleType(normalizeVehicleType(foundVehicle));
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  // Sync any in-progress delivery on mount so rider stays locked on active order
  useEffect(() => {
    let active = true;
    axiosInstance
      .get("orders/active/", { timeout: 8000 })
      .then((res) => {
        if (!active) return;
        const found = extractActiveOrderFromResponse(res.data);
        if (found?.id) {
          const normalized = buildTrackerOrderPayload(found);
          if (normalized?.id) {
            setActiveOrderData(normalized);
            setCurrentRoute("active_order");
          }
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  // Poll available orders globally when not locked on an active delivery
  useEffect(() => {
    if (hasLockedActiveOrder || !isConnected) {
      setIncomingOrder(null);
      return;
    }

    let active = true;

    const pollAvailable = async () => {
      try {
        const res = await axiosInstance.get("orders/available/", {
          timeout: 8000,
        });
        if (!active) return;
        const list = extractAvailableOrders(res.data);
        const nextCandidate = list.find(
          (item: any) =>
            item?.id !== undefined &&
            !dismissedOrderIdsRef.current.has(String(item.id))
        );
        if (nextCandidate) {
          setIncomingOrder((prev: any) =>
            prev?.id === nextCandidate.id ? prev : nextCandidate
          );
        }
      } catch {
        // Ignore transient polling errors
      }
    };

    pollAvailable();
    const timer = setInterval(pollAvailable, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [hasLockedActiveOrder, isConnected]);

  const handleNavigateTab = useCallback(
    (tab: string) => {
      if (hasLockedActiveOrder && tab !== "active_order") {
        setCurrentRoute("active_order");
        Alert.alert(
          "Active Delivery in Progress",
          "Finish or cancel your current delivery before leaving the active tracker."
        );
        return;
      }

      const validRoutes: RiderRoute[] = [
        "home",
        "wallet",
        "history",
        "profile",
        "active_order",
      ];
      if (validRoutes.includes(tab as RiderRoute)) {
        setCurrentRoute(tab as RiderRoute);
      }
    },
    [hasLockedActiveOrder]
  );

  const handleOpenActiveOrder = useCallback((orderPayload?: any) => {
    const normalized = buildTrackerOrderPayload(orderPayload);
    if (!normalized || !normalized.id) {
      Alert.alert(
        "Order Details Missing",
        "Could not load order details. Please try accepting or selecting the order again."
      );
      return;
    }

    setIncomingOrder(null);
    setActiveOrderData(normalized);
    setCurrentRoute("active_order");
  }, []);

  const handleAcceptIncomingRequest = useCallback(async () => {
    if (!incomingOrder?.id || isAcceptingIncoming) return;
    setIsAcceptingIncoming(true);
    try {
      const res = await axiosInstance.post(
        `orders/${incomingOrder.id}/accept/`,
        {},
        { timeout: 10000 }
      );
      const acceptedPayload =
        res.data?.order || res.data?.active_order || res.data || incomingOrder;
      handleOpenActiveOrder({
        ...incomingOrder,
        ...acceptedPayload,
        raw: { ...incomingOrder, ...acceptedPayload },
      });
    } catch (err: any) {
      const msg =
        err?.response?.data?.error ||
        err?.response?.data?.detail ||
        "Could not accept this delivery request.";
      Alert.alert("Request Unavailable", String(msg));
      dismissedOrderIdsRef.current.add(String(incomingOrder.id));
      setIncomingOrder(null);
    } finally {
      setIsAcceptingIncoming(false);
    }
  }, [handleOpenActiveOrder, incomingOrder, isAcceptingIncoming]);

  const handleDeclineIncomingRequest = useCallback(() => {
    if (incomingOrder?.id !== undefined) {
      dismissedOrderIdsRef.current.add(String(incomingOrder.id));
    }
    setIncomingOrder(null);
  }, [incomingOrder]);

  const handleReleaseActiveOrderLock = useCallback(() => {
    setActiveOrderData(null);
    setCurrentRoute("home");
  }, []);

  const handleSelectHistoryOrder = useCallback(
    (order: any) => {
      if (!order) return;
      const statusStr = String(
        order.status || order.raw?.status || ""
      ).toUpperCase();
      const isActive = ACTIVE_BACKEND_STATUSES.includes(statusStr);

      if (isActive) {
        handleOpenActiveOrder(order);
        return;
      }

      const raw = order.raw || order;
      Alert.alert(
        `Order #${order.id ?? raw.id}`,
        `Status: ${statusStr || "UNKNOWN"}\nPickup: ${
          order.pickup || raw.pickup_address || "—"
        }\nDrop-off: ${
          order.dropoff || raw.dropoff_address || "—"
        }\nPayout: ${order.earnings || raw.base_earnings || "—"}`
      );
    },
    [handleOpenActiveOrder]
  );

  const handleLogoutPress = useCallback(async () => {
    try {
      await AsyncStorage.multiRemove(["access_token", "refresh_token"]);
    } catch (e) {
      console.error("Failed to clear tokens on logout:", e);
    }
    onLogout();
  }, [onLogout]);

  const incomingPayout = parseAmount(
    incomingOrder?.dynamic_earnings ??
      incomingOrder?.base_earnings ??
      incomingOrder?.estimated_earnings ??
      incomingOrder?.earnings ??
      0
  );

  return (
    <View className="flex-1 bg-[#06090F]">
      {/* GLOBAL OFFLINE NOTICE BANNER */}
      <OfflineNotice isConnected={isConnected} />

      {/* DYNAMIC SCREEN ROUTER */}
      <View className="flex-1">
        {currentRoute === "home" && !hasLockedActiveOrder && (
          <RiderHomeScreen
            onNavigateTab={handleNavigateTab}
            onSimulateIncomingOrder={handleOpenActiveOrder}
            onOpenActiveOrder={handleOpenActiveOrder}
            onTopUp={() => setCurrentRoute("wallet")}
            profileVehicleType={riderVehicleType}
          />
        )}

        {currentRoute === "wallet" && !hasLockedActiveOrder && (
          <WalletScreen onBack={() => setCurrentRoute("home")} />
        )}

        {(currentRoute === "active_order" || hasLockedActiveOrder) && (
          <ActiveOrderTrackerScreen
            order={activeOrderData}
            onBack={handleReleaseActiveOrderLock}
            onOrderFinished={handleReleaseActiveOrderLock}
          />
        )}

        {currentRoute === "history" && !hasLockedActiveOrder && (
          <RiderOrdersScreen
            onBack={() => setCurrentRoute("home")}
            onSelectOrder={handleSelectHistoryOrder}
          />
        )}

        {currentRoute === "profile" && !hasLockedActiveOrder && (
          <RiderProfileScreen
            onBack={() => setCurrentRoute("home")}
            onSwitchToCustomer={onSwitchToCustomer}
            onLogout={handleLogoutPress}
          />
        )}
      </View>

      {/* GLOBAL INCOMING REQUEST POP-UP (VISIBLE EVEN WHEN ON PROFILE / WALLET) */}
      <Modal
        visible={Boolean(incomingOrder) && !hasLockedActiveOrder}
        transparent
        animationType="slide"
        onRequestClose={handleDeclineIncomingRequest}
      >
        <View className="flex-1 justify-end bg-black/75 px-4 pb-6">
          <View className="rounded-3xl border border-[#E11D48]/50 bg-[#111B2A] p-5">
            <View className="mb-3 flex-row items-center justify-between">
              <View className="rounded-full border border-[#E11D48]/40 bg-[#E11D48]/15 px-3 py-1">
                <Text className="text-[10px] font-black uppercase tracking-wider text-[#FB7185]">
                  New Delivery Request
                </Text>
              </View>
              <Text className="text-lg font-black text-emerald-400">
                {formatNaira(incomingPayout)}
              </Text>
            </View>

            <Text className="mb-3 text-xs font-bold text-slate-300">
              Order #{incomingOrder?.id} •{" "}
              {incomingOrder?.package_type || "Parcel Delivery"}
            </Text>

            <View className="mb-4 rounded-2xl border border-slate-800 bg-[#090D16] p-3.5">
              <View className="mb-2.5 flex-row items-center">
                <View className="mr-2.5 h-2.5 w-2.5 rounded-full bg-emerald-400" />
                <Text
                  className="flex-1 text-xs font-semibold text-white"
                  numberOfLines={2}
                >
                  {incomingOrder?.pickup_address ||
                    incomingOrder?.pickup ||
                    "Pickup location"}
                </Text>
              </View>
              <View className="flex-row items-center">
                <View className="mr-2.5 h-2.5 w-2.5 rounded-full bg-[#E11D48]" />
                <Text
                  className="flex-1 text-xs font-semibold text-white"
                  numberOfLines={2}
                >
                  {incomingOrder?.dropoff_address ||
                    incomingOrder?.dropoff ||
                    "Dropoff location"}
                </Text>
              </View>
            </View>

            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={handleDeclineIncomingRequest}
                disabled={isAcceptingIncoming}
                className="flex-1 items-center justify-center rounded-2xl border border-slate-700 bg-[#090D16] py-3.5"
              >
                <Text className="text-xs font-black uppercase text-slate-300">
                  Skip
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleAcceptIncomingRequest}
                disabled={isAcceptingIncoming}
                className="flex-[2] flex-row items-center justify-center rounded-2xl bg-[#E11D48] py-3.5"
              >
                {isAcceptingIncoming ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Ionicons
                      name="checkmark-circle"
                      size={18}
                      color="#FFFFFF"
                    />
                    <Text className="ml-2 text-xs font-black uppercase text-white">
                      Accept & Start Trip
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
