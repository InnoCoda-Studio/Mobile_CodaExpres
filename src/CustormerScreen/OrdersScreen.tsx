import React, { useState, useCallback, useEffect } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { CustomerStackParamList } from "./Navigation/CustomerTabs";
import api from "../api/client";
import { formatInternationalPrice } from "../utils/currency";

type OrderStatus = "active" | "completed" | "cancelled";

interface CustomerOrder {
  id: string;
  rawStatus: string;
  isAcceptedByRider: boolean;
  status: OrderStatus;
  stage: string;
  pickup: string;
  destination: string;
  pickupHasStreet: boolean;
  dropoffHasStreet: boolean;
  pickupCoords: [number, number];
  dropoffCoords: [number, number] | null;
  amount: number;
  distanceKm: number;
  vehicleType: string;
  dropoffPin?: string;
}

const MAPBOX_TOKEN = process.env.EXPO_PUBLIC_MAPBOX_TOKEN;
const geocodeCache = new Map<string, string>();

const BROAD_LOCATIONS = new Set([
  "",
  "lagos",
  "lagos, nigeria",
  "nigeria",
  "current location",
  "pickup location",
  "drop-off location",
  "dropoff location",
  "destination",
  "unknown",
]);

function cleanAddressText(val: unknown): string {
  if (typeof val === "string") {
    return val.trim();
  }
  if (val && typeof val === "object") {
    const obj = val as Record<string, unknown>;
    for (const key of ["full_address", "address", "place_name", "street", "name"]) {
      const candidate = cleanAddressText(obj[key]);
      if (candidate) return candidate;
    }
  }
  return "";
}

function parseCoord(
  item: Record<string, any>,
  latKeys: string[],
  lngKeys: string[]
): [number, number] | null {
  let lat: number | null = null;
  let lng: number | null = null;

  for (const k of latKeys) {
    const num = Number(item?.[k]);
    if (Number.isFinite(num) && Math.abs(num) > 0.0001) {
      lat = num;
      break;
    }
  }
  for (const k of lngKeys) {
    const num = Number(item?.[k]);
    if (Number.isFinite(num) && Math.abs(num) > 0.0001) {
      lng = num;
      break;
    }
  }

  return lat !== null && lng !== null ? [lng, lat] : null;
}

function resolveClearLocation(
  item: Record<string, any>,
  kind: "pickup" | "dropoff",
  coord: [number, number] | null
): { text: string; hasStreet: boolean } {
  const prefix = kind === "pickup" ? "pickup" : "dropoff";
  const alt = kind === "pickup" ? "origin" : "destination";

  const streetBits = [
    cleanAddressText(item[`${prefix}_street`]),
    cleanAddressText(item[`${prefix}_road`]),
    cleanAddressText(item[`${prefix}_close`]),
    cleanAddressText(item[`${prefix}_landmark`]),
    cleanAddressText(item[`${prefix}_area`]),
  ].filter(Boolean);

  const rawMain =
    cleanAddressText(item[`${prefix}_address`]) ||
    cleanAddressText(item[`${prefix}_location`]) ||
    cleanAddressText(item[prefix]) ||
    cleanAddressText(item[`${alt}_address`]) ||
    cleanAddressText(item[alt]);

  if (streetBits.length > 0) {
    const merged = [...streetBits];
    if (
      rawMain &&
      !BROAD_LOCATIONS.has(rawMain.toLowerCase()) &&
      !merged.some((p) => p.toLowerCase().includes(rawMain.toLowerCase()))
    ) {
      merged.push(rawMain);
    }
    return { text: merged.join(", "), hasStreet: true };
  }

  if (rawMain && !BROAD_LOCATIONS.has(rawMain.toLowerCase())) {
    return { text: rawMain, hasStreet: true };
  }

  if (coord) {
    return {
      text: rawMain || "Lagos, Nigeria",
      hasStreet: false,
    };
  }

  return {
    text:
      rawMain ||
      (kind === "pickup" ? "Pickup address not set" : "Drop-off address not set"),
    hasStreet: false,
  };
}

async function reverseGeocodeStreet(
  coord: [number, number]
): Promise<string | null> {
  if (!MAPBOX_TOKEN) return null;
  const [lng, lat] = coord;
  const key = `${lng.toFixed(4)},${lat.toFixed(4)}`;
  if (geocodeCache.has(key)) {
    return geocodeCache.get(key) || null;
  }

  try {
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json?types=address,poi,neighborhood,locality&limit=1&access_token=${encodeURIComponent(
      MAPBOX_TOKEN
    )}`;
    const res = await fetch(url);
    const data = await res.json();
    const feature = data?.features?.[0];
    const street = cleanAddressText(feature?.place_name || feature?.text);
    if (street && !BROAD_LOCATIONS.has(street.toLowerCase())) {
      geocodeCache.set(key, street);
      return street;
    }
  } catch {
    // Ignore transient geocoding error
  }
  return null;
}

export default function OrdersScreen() {
  const insets = useSafeAreaInsets();
  const navigation =
    useNavigation<NativeStackNavigationProp<CustomerStackParamList>>();

  const [filter, setFilter] = useState<OrderStatus>("active");
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const enrichOrdersWithStreets = useCallback(
    async (list: CustomerOrder[]) => {
      const updated = await Promise.all(
        list.map(async (ord) => {
          let nextPickup = ord.pickup;
          let nextDestination = ord.destination;

          if (!ord.pickupHasStreet && ord.pickupCoords) {
            const street = await reverseGeocodeStreet(ord.pickupCoords);
            if (street) nextPickup = street;
          }

          if (!ord.dropoffHasStreet && ord.dropoffCoords) {
            const street = await reverseGeocodeStreet(ord.dropoffCoords);
            if (street) nextDestination = street;
          }

          return {
            ...ord,
            pickup: nextPickup,
            destination: nextDestination,
          };
        })
      );

      setOrders(updated);
    },
    []
  );

  const fetchOrders = async () => {
    try {
      const response = await api.get("/orders/");
      const rawData = response.data.results || response.data || [];

      const mappedOrders: CustomerOrder[] = rawData.map((item: any) => {
        const rawStatus = String(item.status || "").trim().toUpperCase();
        let status: OrderStatus = "active";
        if (["DELIVERED", "COMPLETED"].includes(rawStatus)) {
          status = "completed";
        } else if (["CANCELLED", "REJECTED"].includes(rawStatus)) {
          status = "cancelled";
        }

        const hasRiderAssigned = Boolean(
          item.rider ||
            item.rider_id ||
            [
              "ACCEPTED",
              "ARRIVED_PICKUP",
              "PICKED_UP",
              "IN_TRANSIT",
              "ARRIVED_DROPOFF",
              "COMPLETED",
              "DELIVERED",
            ].includes(rawStatus)
        );

        const pickupCoord =
          parseCoord(
            item,
            ["pickup_latitude", "pickup_lat", "origin_lat"],
            ["pickup_longitude", "pickup_lng", "origin_lng"]
          ) ?? [3.3792, 6.5244];

        const dropoffCoord = parseCoord(
          item,
          ["dropoff_latitude", "dropoff_lat", "destination_lat"],
          ["dropoff_longitude", "dropoff_lng", "destination_lng"]
        );

        const amount = Number(
          item.dynamic_earnings ??
            item.base_earnings ??
            item.total_fare ??
            item.fare ??
            item.price ??
            2500
        );

        const distanceKm = Number(item.distance_km ?? item.distance ?? 0) || 0;
        const vehicleType = String(
          item.required_vehicle || item.vehicle_type || "MOTORCYCLE"
        );

        const stageLabel =
          status === "active" && !hasRiderAssigned
            ? "Finding Rider"
            : item.stage || item.status_display || item.status || "In Progress";

        const pickupResolved = resolveClearLocation(item, "pickup", pickupCoord);
        const dropoffResolved = resolveClearLocation(
          item,
          "dropoff",
          dropoffCoord
        );

        return {
          id: String(item.id),
          rawStatus,
          isAcceptedByRider: hasRiderAssigned,
          status,
          stage: stageLabel,
          pickup: pickupResolved.text,
          destination: dropoffResolved.text,
          pickupHasStreet: pickupResolved.hasStreet,
          dropoffHasStreet: dropoffResolved.hasStreet,
          pickupCoords: pickupCoord,
          dropoffCoords: dropoffCoord,
          amount,
          distanceKm,
          vehicleType,
          dropoffPin: item.dropoff_pin || item.delivery_pin || undefined,
        };
      });

      setOrders(mappedOrders);
      enrichOrdersWithStreets(mappedOrders);
    } catch (err) {
      console.log("Fetch orders error:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      fetchOrders();
    }, [])
  );

  useEffect(() => {
    if (orders.some((o) => !o.pickupHasStreet || !o.dropoffHasStreet)) {
      enrichOrdersWithStreets(orders);
    }
  }, [enrichOrdersWithStreets, orders]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchOrders();
  };

  const filteredOrders = orders.filter((order) => order.status === filter);

  const handleTrackOrder = (order: CustomerOrder) => {
    if (order.status !== "active") return;

    if (!order.isAcceptedByRider) {
      navigation.navigate("FindingRider", {
        orderId: order.id,
        pickup: order.pickup,
        dropoff: order.destination,
        pickupCoords: order.pickupCoords,
        dropoffCoords: order.dropoffCoords,
        numericPrice: order.amount,
        price: `₦${Math.round(order.amount).toLocaleString("en-NG")}`,
        distanceKm: order.distanceKm,
        vehicleType: order.vehicleType,
        dropoffPin: order.dropoffPin,
      });
      return;
    }

    navigation.navigate("DeliveryTracking", {
      orderId: order.id,
      serviceType: "delivery",
    });
  };

  const handleBookAgain = (_order: CustomerOrder) => {
    navigation.navigate("PackageDelivery");
  };

  const renderOrder = (order: CustomerOrder) => {
    const actionLabel =
      order.status !== "active"
        ? "Book Another Rider"
        : order.isAcceptedByRider
        ? "Track Delivery"
        : "Continue Finding Rider";

    return (
      <View
        key={order.id}
        className="bg-[#1E293B] rounded-[22px] p-4 mb-4 border border-[#334155]"
      >
        {/* Order header */}
        <View className="flex-row items-center justify-between mb-5">
          <View className="flex-row items-center flex-1">
            <View className="w-12 h-12 rounded-2xl bg-[#0284C720] items-center justify-center">
              <Ionicons name="cube" size={23} color="#38BDF8" />
            </View>

            <View className="ml-3 flex-1">
              <Text className="text-white text-[15px] font-extrabold">
                Package Delivery
              </Text>
              <Text className="text-[#94A3B8] text-xs mt-1">
                Order #{order.id} • {order.vehicleType}
              </Text>
            </View>
          </View>

          <View className="bg-[#0F172A] px-3 py-2 rounded-xl">
            <Text
              className={`text-[10px] font-extrabold ${
                order.status === "active"
                  ? "text-[#38BDF8]"
                  : order.status === "completed"
                  ? "text-[#34D399]"
                  : "text-[#FB7185]"
              }`}
            >
              {order.status === "active" && !order.isAcceptedByRider
                ? "SEARCHING"
                : order.status.toUpperCase()}
            </Text>
          </View>
        </View>

        {/* Pickup (Where rider picks up parcel) */}
        <View className="flex-row items-start">
          <View className="mt-1 w-6 h-6 rounded-full bg-emerald-500/15 border border-emerald-400/40 items-center justify-center">
            <Ionicons name="radio-button-on" size={14} color="#34D399" />
          </View>
          <View className="ml-3 flex-1">
            <Text className="text-emerald-400 text-[10px] font-extrabold uppercase tracking-wider">
              Pickup • Rider Collects From
            </Text>
            <Text
              className="text-white text-sm font-semibold mt-0.5"
              numberOfLines={2}
            >
              {order.pickup}
            </Text>
          </View>
        </View>

        <View className="flex-row items-center ml-[11px] my-1.5">
          <View className="w-[2px] h-5 bg-[#334155]" />
          <Ionicons
            name="arrow-down"
            size={12}
            color="#64748B"
            style={{ marginLeft: -7, marginTop: 10 }}
          />
        </View>

        {/* Drop-off (Where rider delivers parcel) */}
        <View className="flex-row items-start mb-5">
          <View className="mt-1 w-6 h-6 rounded-full bg-rose-500/15 border border-rose-400/40 items-center justify-center">
            <Ionicons name="location" size={14} color="#FB7185" />
          </View>
          <View className="ml-3 flex-1">
            <Text className="text-rose-400 text-[10px] font-extrabold uppercase tracking-wider">
              Drop-off • Rider Delivers To
            </Text>
            <Text
              className="text-white text-sm font-semibold mt-0.5"
              numberOfLines={2}
            >
              {order.destination}
            </Text>
          </View>
        </View>

        {/* Order information */}
        <View className="border-t border-[#334155] pt-4 mb-4 flex-row justify-between">
          <View className="flex-1 mr-3">
            <Text className="text-[#94A3B8] text-xs mb-1">Order status</Text>
            <Text className="text-white text-xs font-semibold" numberOfLines={1}>
              {order.stage}
            </Text>
          </View>

          <View className="items-end">
            <Text className="text-[#94A3B8] text-xs mb-1">Delivery fee</Text>
            <Text className="text-white text-base font-extrabold">
              {formatInternationalPrice(order.amount)}
            </Text>
          </View>
        </View>

        {/* Order action */}
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() =>
            order.status === "active"
              ? handleTrackOrder(order)
              : handleBookAgain(order)
          }
          className={`py-4 rounded-2xl flex-row items-center justify-center ${
            order.status === "active" ? "bg-[#E11D48]" : "bg-[#0F172A]"
          }`}
        >
          <Ionicons
            name={order.status === "active" ? "search-outline" : "repeat-outline"}
            size={19}
            color="#FFFFFF"
          />
          <Text className="text-white font-bold text-sm mx-3">
            {actionLabel}
          </Text>
          <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <View className="flex-1 bg-[#090D16]" style={{ paddingTop: insets.top }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: 18,
          paddingBottom: 35,
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#38BDF8"
          />
        }
      >
        {/* Header */}
        <View className="flex-row items-center justify-between mt-5 mb-5">
          <View>
            <Text className="text-white text-[28px] font-extrabold">
              My Orders
            </Text>
            <Text className="text-[#94A3B8] text-xs mt-1">
              Manage your package deliveries
            </Text>
          </View>

          <View className="w-12 h-12 rounded-2xl bg-[#1E293B] items-center justify-center">
            <Ionicons name="receipt-outline" size={24} color="#FFFFFF" />
          </View>
        </View>

        {/* Filters */}
        <View className="flex-row mb-6">
          {(["active", "completed", "cancelled"] as const).map((item, index) => (
            <TouchableOpacity
              key={item}
              onPress={() => setFilter(item)}
              activeOpacity={0.8}
              className={`flex-1 py-3 rounded-xl items-center ${
                index < 2 ? "mr-2" : ""
              } ${filter === item ? "bg-[#E11D48]" : "bg-[#1E293B]"}`}
            >
              <Text
                className={`text-xs font-bold ${
                  filter === item ? "text-white" : "text-[#94A3B8]"
                }`}
              >
                {item.charAt(0).toUpperCase() + item.slice(1)}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Orders Header count */}
        <View className="flex-row items-center justify-between mb-4">
          <Text className="text-white text-lg font-extrabold">
            {filter.charAt(0).toUpperCase() + filter.slice(1)} Orders
          </Text>
          <Text className="text-[#94A3B8] text-xs">
            {filteredOrders.length} orders
          </Text>
        </View>

        {loading ? (
          <View className="py-20 items-center justify-center">
            <ActivityIndicator size="large" color="#E11D48" />
            <Text className="text-slate-400 text-xs mt-3">
              Loading your orders...
            </Text>
          </View>
        ) : filteredOrders.length > 0 ? (
          filteredOrders.map(renderOrder)
        ) : (
          <View className="bg-[#1E293B] rounded-2xl items-center py-12 mb-5">
            <Ionicons name="file-tray-outline" size={45} color="#64748B" />
            <Text className="text-white font-bold text-base mt-3">
              No {filter} orders
            </Text>
            <Text className="text-[#94A3B8] text-xs mt-2">
              Your orders will appear here automatically.
            </Text>
          </View>
        )}

        {/* New booking */}
        <Text className="text-white text-lg font-extrabold mt-5 mb-4">
          Book Another Service
        </Text>

        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => navigation.navigate("PackageDelivery")}
          className="bg-[#1E293B] border border-[#334155] rounded-2xl p-4 flex-row items-center"
        >
          <View className="w-12 h-12 rounded-2xl bg-[#0284C720] items-center justify-center">
            <Ionicons name="cube-outline" size={26} color="#38BDF8" />
          </View>
          <View className="ml-4 flex-1">
            <Text className="text-white font-extrabold text-base">
              Package Delivery
            </Text>
            <Text className="text-[#94A3B8] text-xs mt-1">
              Send documents, parcels, or goods across town
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#64748B" />
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}
