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
  ActivityIndicator,
  ScrollView,
} from "react-native";
import Mapbox from "@rnmapbox/maps";
import * as Location from "expo-location";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import axiosInstance from "../api/client";
import { useRiderLocationHeartbeat } from "../hooks/useRiderLocationHeartbeat";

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
  pickupCoords?: [number, number] | null; // [lng, lat]
  dropoffCoords?: [number, number] | null; // [lng, lat]
  distance: string;
  estimatedEarnings: string;
  customerName: string;
  customerPhone: string;
  packageType: string;
  vehicleType?: string;
  status?: string;
  raw?: any;
  pickupDistanceText: string;
  dropoffDistanceText: string;
}

type Props = {
  navigation?: any;
  walletBalance?: number;
  minimumFloat?: number;
  isFrozen?: boolean;
  currencySymbol?: string;
  riderVehicleType?: "BICYCLE" | "MOTORCYCLE" | "CAR";
  profileVehicleType?: "BICYCLE" | "MOTORCYCLE" | "CAR";
  stats?: RiderStatsSummary;
  onTopUp?: () => void;
  onNavigateTab?: (tab: string) => void;
  onSimulateIncomingOrder?: (order?: IncomingDispatchOrder) => void;
  onOpenActiveOrder?: (order: IncomingDispatchOrder) => void;
};

type RouteOverlayState = {
  pickupCoords: [number, number] | null;
  dropoffCoords: [number, number] | null;
  toPickupLine: GeoJSON.Feature<GeoJSON.LineString> | null;
  toDropoffLine: GeoJSON.Feature<GeoJSON.LineString> | null;
  pickupDistanceText: string;
  dropoffDistanceText: string;
};

const ACTIVE_ORDER_STATUSES = new Set([
  "ACCEPTED",
  "ASSIGNED",
  "ARRIVED",
  "ARRIVED_PICKUP",
  "PICKED_UP",
  "IN_TRANSIT",
  "ARRIVED_DROPOFF",
]);

function normalizeVehicle(rawVehicle: unknown): "BICYCLE" | "MOTORCYCLE" | "CAR" {
  const v = String(rawVehicle || "").trim().toUpperCase();
  if (
    v === "BICYCLE" ||
    v === "BIKE" ||
    v === "CYCLE" ||
    v === "E_BIKE" ||
    v === "E-BIKE"
  ) {
    return "BICYCLE";
  }
  if (v === "CAR" || v === "VEHICLE" || v === "VAN") {
    return "CAR";
  }
  return "MOTORCYCLE";
}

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

function computeFairRiderPayout(
  distanceKm: number,
  vehicleType: string
): number {
  const km = Math.max(1, distanceKm || 1);
  const v = normalizeVehicle(vehicleType);
  const base = v === "CAR" ? 1500 : v === "BICYCLE" ? 500 : 800;
  const perKm = v === "CAR" ? 420 : v === "BICYCLE" ? 180 : 260;
  const riderShare = 0.85;
  const gross = base + km * perKm;
  return Math.round((gross * riderShare) / 50) * 50;
}

function getVehicleIconName(
  vehicleType?: string
): React.ComponentProps<typeof Ionicons>["name"] {
  const v = normalizeVehicle(vehicleType);
  if (v === "BICYCLE") return "bicycle";
  if (v === "CAR") return "car";
  return "flash";
}

function haversineKm(
  [lon1, lat1]: [number, number],
  [lon2, lat2]: [number, number]
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.sqrt(a));
}

function extractCoordPair(
  item: any,
  latKeys: string[],
  lngKeys: string[]
): [number, number] | null {
  let lat: number | null = null;
  let lng: number | null = null;

  for (const key of latKeys) {
    const num = parseNumeric(item?.[key], NaN);
    if (Number.isFinite(num) && Math.abs(num) > 0.0001) {
      lat = num;
      break;
    }
  }
  for (const key of lngKeys) {
    const num = parseNumeric(item?.[key], NaN);
    if (Number.isFinite(num) && Math.abs(num) > 0.0001) {
      lng = num;
      break;
    }
  }

  return lat !== null && lng !== null ? [lng, lat] : null;
}

async function geocodeLagosPlace(
  queryText: string
): Promise<[number, number] | null> {
  if (!token || !queryText.trim()) return null;
  try {
    const encoded = encodeURIComponent(`${queryText}, Lagos, Nigeria`);
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encoded}.json?access_token=${token}&country=ng&limit=1&proximity=3.505,6.4698`;
    const res = await fetch(url);
    const data = await res.json();
    const center = data?.features?.[0]?.center;
    if (Array.isArray(center) && center.length >= 2) {
      return [Number(center[0]), Number(center[1])];
    }
  } catch {
    // Graceful fallback if offline
  }
  return null;
}

const BROAD_PICKUP_STRINGS = new Set([
  "",
  "lagos",
  "lagos, nigeria",
  "nigeria",
  "current location",
  "pickup location",
  "unknown",
]);

function isBroadLabel(val: unknown): boolean {
  return BROAD_PICKUP_STRINGS.has(String(val ?? "").trim().toLowerCase());
}

async function reverseGeocodeCoord(
  coord: [number, number]
): Promise<string | null> {
  if (!token) return null;
  try {
    const [lng, lat] = coord;
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json?types=address,poi,neighborhood,locality&limit=1&access_token=${encodeURIComponent(
      token
    )}`;
    const res = await fetch(url);
    const data = await res.json();
    const feature = data?.features?.[0];
    const place = String(feature?.place_name || feature?.text || "").trim();
    if (place && !isBroadLabel(place)) {
      return place;
    }
  } catch {
    // Ignore transient geocoding error
  }
  return null;
}



async function buildLegRoute(
  start: [number, number],
  end: [number, number],
  vehicleType: "BICYCLE" | "MOTORCYCLE" | "CAR"
): Promise<{
  geometry: GeoJSON.LineString;
  label: string;
  km: number;
}> {
  const profile =
    vehicleType === "BICYCLE" ? "cycling" : "driving";

  if (token) {
    try {
      const url =
        `https://api.mapbox.com/directions/v5/mapbox/${profile}/` +
        `${start[0]},${start[1]};${end[0]},${end[1]}` +
        `?geometries=geojson&overview=full&access_token=${token}`;

      const res = await fetch(url);

      if (!res.ok) {
        throw new Error(`Mapbox route failed: ${res.status}`);
      }

      const data = await res.json();
      const route = data?.routes?.[0];

      if (route?.geometry?.coordinates?.length) {
        const km = Number(route.distance) / 1000;
        const mins = Math.max(
          1,
          Math.round(Number(route.duration) / 60)
        );

        return {
          geometry: route.geometry,
          label: `${km.toFixed(1)} km • ${mins} min`,
          km,
        };
      }
    } catch (error) {
      if (__DEV__) {
        console.log("Route calculation error:", error);
      }
    }
  }

  // Fallback is approximate, not a real road distance.
  const km = haversineKm(start, end);
  const mins = Math.max(2, Math.round((km / 22) * 60));

  return {
    geometry: {
      type: "LineString",
      coordinates: [start, end],
    },
    label: `Approx. ${km.toFixed(1)} km • ${mins} min`,
    km,
  };
}
function normalizeDispatchOrder(
  item: any,
  symbol = "₦",
  fallbackVehicle: "BICYCLE" | "MOTORCYCLE" | "CAR" = "BICYCLE"
): IncomingDispatchOrder | null {
  if (!item) return null;
  const orderCandidate =
    item.order && typeof item.order === "object" ? item.order : item;

  const orderId = String(
    orderCandidate.id ??
      orderCandidate.order_id ??
      orderCandidate.reference ??
      ""
  ).trim();
  if (!orderId) return null;

  const vehicleType = normalizeVehicle(
    orderCandidate.required_vehicle ??
      orderCandidate.vehicle_type ??
      fallbackVehicle
  );

  const distRaw =
    orderCandidate.distance_km ??
    orderCandidate.distance ??
    orderCandidate.total_distance;
  const distNum = parseNumeric(distRaw, -1);
  const distanceLabel =
    distNum > 0
      ? `${distNum.toFixed(1)} km`
      : typeof distRaw === "string" && distRaw.trim() && distNum !== 0
      ? distRaw.trim().toLowerCase().includes("km")
        ? distRaw.trim()
        : `${distRaw.trim()} km`
      : "Nearby";

  const payoutCandidate = [
    orderCandidate.dynamic_earnings,
    orderCandidate.final_earnings,
    orderCandidate.base_earnings,
    orderCandidate.rider_earning,
    orderCandidate.estimated_earnings,
    orderCandidate.estimatedEarnings,
    orderCandidate.fare,
    orderCandidate.amount,
  ].find((val) => parseNumeric(val, 0) > 0);

  const computedPayout =
    payoutCandidate !== undefined
      ? parseNumeric(payoutCandidate, 0)
      : computeFairRiderPayout(distNum > 0 ? distNum : 2.5, vehicleType);

  const customerObj =
    orderCandidate.customer && typeof orderCandidate.customer === "object"
      ? orderCandidate.customer
      : {};
  const customerFullName = [customerObj.first_name, customerObj.last_name]
    .filter(Boolean)
    .join(" ")
    .trim();

  const customerName = String(
    orderCandidate.customer_name ??
      orderCandidate.customerName ??
      (customerFullName ||
        customerObj.full_name ||
        customerObj.username ||
        orderCandidate.pickup_contact_name ||
        "Customer")
  );

  const customerPhone = String(
    orderCandidate.customer_phone ??
      orderCandidate.customerPhone ??
      customerObj.phone_number ??
      orderCandidate.pickup_contact_phone ??
      ""
  );

  const pickupCoords = extractCoordPair(
    orderCandidate,
    ["pickup_latitude", "pickup_lat", "origin_lat"],
    ["pickup_longitude", "pickup_lng", "origin_lng"]
  );

  const dropoffCoords = extractCoordPair(
    orderCandidate,
    ["dropoff_latitude", "dropoff_lat", "destination_lat"],
    ["dropoff_longitude", "dropoff_lng", "destination_lng"]
  );

  return {
    id: orderId,
    pickup: String(
      orderCandidate.pickup_address ??
        orderCandidate.pickup ??
        "Pickup location"
    ),
    dropoff: String(
      orderCandidate.dropoff_address ??
        orderCandidate.dropoff ??
        "Dropoff location"
    ),
    pickupCoords,
    dropoffCoords,
    distance: distanceLabel,
    estimatedEarnings: formatNairaAmount(computedPayout, symbol),
    customerName,
    customerPhone,
    packageType: String(
      orderCandidate.package_type ??
        orderCandidate.packageType ??
        "Parcel Delivery"
    ),
    vehicleType,
    status: String(orderCandidate.status ?? "").toUpperCase(),
    raw: orderCandidate,
  };
}

function extractOrdersList(payload: any): any[] {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.results)) return payload.results;
  if (Array.isArray(payload?.orders)) return payload.orders;
  if (payload?.order && typeof payload.order === "object") return [payload.order];
  if (payload?.active_order && typeof payload.active_order === "object") {
    return [payload.active_order];
  }
  if (payload?.id) return [payload];
  return [];
}

export default function RiderHomeScreen({
  navigation,
  walletBalance = 0,
  minimumFloat = 500,
  isFrozen = false,
  currencySymbol = "₦",
  riderVehicleType = "BICYCLE",
  profileVehicleType,
  stats,
  onTopUp = () => {},
  onNavigateTab = () => {},
  onSimulateIncomingOrder = () => {},
  onOpenActiveOrder,
}: Props) {
  const insets = useSafeAreaInsets();
  const cameraRef = useRef<Mapbox.Camera>(null);

  const propRuns = stats?.todaysRuns ?? 0;
  const propEarnings = stats?.todaysEarnings ?? 0;
  const propRating = stats?.rating ?? "5.0";

  const [liveBalance, setLiveBalance] = useState<number>(walletBalance);
  const [liveMinFloat, setLiveMinFloat] = useState<number>(minimumFloat);
  const [liveIsFrozen, setLiveIsFrozen] = useState<boolean>(isFrozen);
  const [vehicleType, setVehicleType] = useState<
    "BICYCLE" | "MOTORCYCLE" | "CAR"
  >(normalizeVehicle(profileVehicleType ?? riderVehicleType));
  const [liveStats, setLiveStats] = useState<RiderStatsSummary>({
    todaysRuns: propRuns,
    todaysEarnings: propEarnings,
    rating: propRating,
  });

  const [isOnline, setIsOnline] = useState(false);
  const [riderCoords, setRiderCoords] = useState<[number, number]>([
    3.505,
    6.4698,
  ]);
  const [activeOrder, setActiveOrder] = useState<IncomingDispatchOrder | null>(
    null
  );
  const [incomingOrder, setIncomingOrder] =
    useState<IncomingDispatchOrder | null>(null);
  const [routeOverlay, setRouteOverlay] = useState<RouteOverlayState>({
    pickupCoords: null,
    dropoffCoords: null,
    toPickupLine: null,
    toDropoffLine: null,
    pickupDistanceText: "",
    dropoffDistanceText: "",
  });
  const [timeLeft, setTimeLeft] = useState(15);
  const [isActionSubmitting, setIsActionSubmitting] = useState(false);

  const pulseAnim = useRef(new Animated.Value(0)).current;
  const dotPulse = useRef(new Animated.Value(1)).current;
  const pollingBusyRef = useRef(false);
  const activeOrderBusyRef = useRef(false);
  const walletBusyRef = useRef(false);
  const appStateRef = useRef(AppState.currentState);
  const declinedIdsRef = useRef<Set<string>>(new Set());

  // Push live GPS heartbeat every 5s when rider is online
  useRiderLocationHeartbeat({ isOnline, intervalMs: 5000 });

  useEffect(() => {
    setVehicleType(normalizeVehicle(profileVehicleType ?? riderVehicleType));
  }, [profileVehicleType, riderVehicleType]);

  // Read rider's actual vehicle from profile endpoint so bicycle is never mislabeled
  useEffect(() => {
    let active = true;
    axiosInstance
      .get("auth/users/me/", { timeout: 8000 })
      .then((res) => {
        if (!active) return;
        const u = res.data || {};
        const rp = u.rider_profile || u.profile || {};
        const foundVehicle =
          rp.vehicle_type || u.vehicle_type || rp.vehicle || u.vehicle;
        if (foundVehicle) {
          setVehicleType(normalizeVehicle(foundVehicle));
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  // Continuously watch rider's live movement on the map
  useEffect(() => {
    let mounted = true;
    let watcher: Location.LocationSubscription | null = null;

    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== "granted") return;

        const initial = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High,
        });
        if (mounted) {
          const startCoords: [number, number] = [
            initial.coords.longitude,
            initial.coords.latitude,
          ];
          setRiderCoords(startCoords);
          cameraRef.current?.setCamera({
            centerCoordinate: startCoords,
            zoomLevel: 14.5,
            animationDuration: 600,
          });
        }

        watcher = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.High,
            timeInterval: 2000,
            distanceInterval: 5,
          },
          (pos) => {
            if (!mounted) return;
            const movedCoords: [number, number] = [
              pos.coords.longitude,
              pos.coords.latitude,
            ];
            setRiderCoords(movedCoords);
            if (!incomingOrder) {
              cameraRef.current?.setCamera({
                centerCoordinate: movedCoords,
                animationDuration: 500,
              });
            }
          }
        );
      } catch {
        // Keep last known coordinates
      }
    })();

    return () => {
      mounted = false;
      watcher?.remove();
    };
  }, [incomingOrder]);

  const openOrderTracker = useCallback(
    (targetOrder: IncomingDispatchOrder) => {
      if (onOpenActiveOrder) {
        onOpenActiveOrder(targetOrder);
        return;
      }
      if (navigation?.navigate) {
        navigation.navigate("ActiveOrderTracker", {
          order: targetOrder,
          orderId: targetOrder.id,
          raw: targetOrder.raw,
        });
        return;
      }
      onSimulateIncomingOrder(targetOrder);
    },
    [navigation, onOpenActiveOrder, onSimulateIncomingOrder]
  );

  const checkActiveOrder = useCallback(async () => {
    if (activeOrderBusyRef.current) return;
    activeOrderBusyRef.current = true;

    try {
      const res = await axiosInstance.get("orders/active/", {
        timeout: 8000,
      });
      const list = extractOrdersList(res.data);
      const matched = list
        .map((item) =>
          normalizeDispatchOrder(item, currencySymbol, vehicleType)
        )
        .find(
          (item): item is IncomingDispatchOrder =>
            Boolean(item) &&
            ACTIVE_ORDER_STATUSES.has(String(item?.status || "").toUpperCase())
        );

      setActiveOrder(matched || null);
      if (matched) {
        openOrderTracker(matched);
      }
    } catch (err: any) {
      const status = err?.response?.status;
      if (status === 404 || status === 204) {
        setActiveOrder(null);
      }
    } finally {
      activeOrderBusyRef.current = false;
    }
  }, [currencySymbol, openOrderTracker, vehicleType]);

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
      if (data.vehicle_type) {
        setVehicleType(normalizeVehicle(data.vehicle_type));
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
    checkActiveOrder();

    const unsubscribeFocus = navigation?.addListener?.("focus", () => {
      checkWalletBalance();
      checkActiveOrder();
    });

    const sub = AppState.addEventListener("change", (nextState) => {
      const prev = appStateRef.current;
      appStateRef.current = nextState;

      if (
        (prev === "background" || prev === "inactive") &&
        nextState === "active"
      ) {
        checkWalletBalance();
        checkActiveOrder();
      }
    });

    return () => {
      unsubscribeFocus?.();
      sub.remove();
    };
  }, [checkActiveOrder, checkWalletBalance, navigation]);

  useEffect(() => {
    const interval = setInterval(checkActiveOrder, isOnline ? 5000 : 12000);
    return () => clearInterval(interval);
  }, [checkActiveOrder, isOnline]);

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

   useEffect(() => {
    if (!incomingOrder) {
      setRouteOverlay({
        pickupCoords: null,
        dropoffCoords: null,
        toPickupLine: null,
        toDropoffLine: null,
        pickupDistanceText: "",
        dropoffDistanceText: "",
      });
      return;
    }

    let cancelled = false;
    const activeVehicle = normalizeVehicle(
      incomingOrder.vehicleType || vehicleType
    );

    (async () => {
      const pCoords =
        incomingOrder.pickupCoords ??
        (await geocodeLagosPlace(incomingOrder.pickup));
      const dCoords =
        incomingOrder.dropoffCoords ??
        (await geocodeLagosPlace(incomingOrder.dropoff));

      if (cancelled || !pCoords) return;

      const resolvedPickupStreet = isBroadLabel(incomingOrder.pickup)
        ? await reverseGeocodeCoord(pCoords)
        : null;

      if (cancelled) return;


      const pickupLeg = await buildLegRoute(riderCoords, pCoords, activeVehicle);
      const dropoffLeg = dCoords
        ? await buildLegRoute(pCoords, dCoords, activeVehicle)
        : null;

      if (cancelled) return;

      const totalKm = pickupLeg.km + (dropoffLeg?.km || 0);
      const fairPayout = computeFairRiderPayout(totalKm, activeVehicle);

           setIncomingOrder((prev) => {
        if (!prev || prev.id !== incomingOrder.id) return prev;
        const currentNum = parseNumeric(prev.estimatedEarnings, 0);
        return {
          ...prev,
          pickup: resolvedPickupStreet || prev.pickup,
          pickupDistanceText: pickupLeg.label,
          dropoffDistanceText: dropoffLeg ? dropoffLeg.label : prev.distance,
          distance: `${totalKm.toFixed(1)} km`,
          estimatedEarnings:
            currentNum > 0
              ? prev.estimatedEarnings
              : formatNairaAmount(fairPayout, currencySymbol),
        };
      });

      setRouteOverlay({
        pickupCoords: pCoords,
        dropoffCoords: dCoords,
        toPickupLine: {
          type: "Feature",
          properties: {},
          geometry: pickupLeg.geometry,
        },
        toDropoffLine: dropoffLeg
          ? {
              type: "Feature",
              properties: {},
              geometry: dropoffLeg.geometry,
            }
          : null,
        pickupDistanceText: pickupLeg.label,
        dropoffDistanceText: dropoffLeg
          ? dropoffLeg.label
          : incomingOrder.distance,
      });

      const allPts: [number, number][] = [riderCoords, pCoords];
      if (dCoords) allPts.push(dCoords);

      const lngs = allPts.map((pt) => pt[0]);
      const lats = allPts.map((pt) => pt[1]);
      cameraRef.current?.fitBounds(
        [Math.max(...lngs), Math.max(...lats)],
        [Math.min(...lngs), Math.min(...lats)],
        [110, 44, 340, 44],
        700
      );
    })();

    return () => {
      cancelled = true;
    };
  }, [incomingOrder?.id, currencySymbol, vehicleType]);

  const pollIncomingOrders = useCallback(async () => {
    if (!isOnline || incomingOrder || pollingBusyRef.current) return;
    pollingBusyRef.current = true;

    try {
      const res = await axiosInstance.get("orders/available/", {
        timeout: 8000,
      });
      const list = extractOrdersList(res.data);
      const candidate = list[0] ?? null;

      const normalized = normalizeDispatchOrder(
        candidate,
        currencySymbol,
        vehicleType
      );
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
  }, [currencySymbol, incomingOrder, isOnline, vehicleType]);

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
        axiosInstance
          .patch("orders/location/", {
            latitude: riderCoords[1],
            longitude: riderCoords[0],
            is_available: false,
          })
          .catch(() => {});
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
      riderCoords,
    ]
  );

  const triggerSimulatedOrder = useCallback(() => {
    const sampleDistKm = 6.4;
    const fairAmount = computeFairRiderPayout(sampleDistKm, vehicleType);
    setIncomingOrder({
      id: "CDX-94821",
      pickup: "Bola Matanmi St, Lekki Phase 1",
      dropoff: "Royal Garden Estate, Ajah",
      pickupCoords: [3.4756, 6.4478],
      dropoffCoords: [3.5535, 6.4738],
      distance: `${sampleDistKm.toFixed(1)} km`,
      estimatedEarnings: formatNairaAmount(fairAmount, currencySymbol),
      customerName: "Paul O.",
      customerPhone: "+2348031234567",
      packageType: "Documents & Laptop Box",
      vehicleType,
      status: "PENDING",
      pickupDistanceText: "1.8 km • 6 min",
      dropoffDistanceText: "4.6 km • 14 min",
    });
  }, [currencySymbol, vehicleType]);

  const handleAcceptOrder = async () => {
    if (!incomingOrder || isActionSubmitting) return;
    const acceptedOrder = { ...incomingOrder };
    setIsActionSubmitting(true);

    try {
      let backendOrderObj = acceptedOrder.raw;
      const numericId = Number(acceptedOrder.id);
      if (Number.isInteger(numericId) && numericId > 0) {
        const res = await axiosInstance.post(
          `orders/${numericId}/accept/`,
          {},
          { timeout: 10000 }
        );
        backendOrderObj = res.data?.order || res.data || acceptedOrder.raw;
      }

      const normalizedAccepted: IncomingDispatchOrder = {
        ...acceptedOrder,
        status: String(backendOrderObj?.status || "ACCEPTED").toUpperCase(),
        raw: backendOrderObj,
      };

      setIncomingOrder(null);
      setActiveOrder(normalizedAccepted);
      openOrderTracker(normalizedAccepted);
    } catch (err: any) {
      const msg =
        err?.response?.data?.error ||
        err?.response?.data?.detail ||
        "Could not accept order. It may have been assigned to another rider.";
      Alert.alert("Order Unavailable", msg);
      setIncomingOrder(null);
      checkActiveOrder();
    } finally {
      setIsActionSubmitting(false);
    }
  };

  const handleDeclineOrder = () => {
    if (!incomingOrder) return;
    declinedIdsRef.current.add(incomingOrder.id);
    setIncomingOrder(null);
  };

  const displayedVehicle = normalizeVehicle(
    incomingOrder?.vehicleType || vehicleType
  );
  const riderIcon = getVehicleIconName(displayedVehicle);

  return (
    <View className="flex-1 bg-[#06090F]">
      {/* MAPBOX MAP & LIVE RIDER + PICKUP/DROPOFF ROUTES */}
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
              ref={cameraRef}
              defaultSettings={{
                centerCoordinate: riderCoords,
                zoomLevel: 14,
              }}
            />

            {/* PICKUP ROUTE (EMERALD: RIDER -> PICKUP) */}
            {routeOverlay.toPickupLine && (
              <Mapbox.ShapeSource
                id="pickupLegSource"
                shape={routeOverlay.toPickupLine}
              >
                <Mapbox.LineLayer
                  id="pickupLegLayer"
                  style={{
                    lineColor: "#10B981",
                    lineWidth: 4.5,
                    lineCap: "round",
                    lineJoin: "round",
                  }}
                />
              </Mapbox.ShapeSource>
            )}

            {/* DROPOFF ROUTE (CRIMSON: PICKUP -> DROPOFF) */}
            {routeOverlay.toDropoffLine && (
              <Mapbox.ShapeSource
                id="dropoffLegSource"
                shape={routeOverlay.toDropoffLine}
              >
                <Mapbox.LineLayer
                  id="dropoffLegLayer"
                  style={{
                    lineColor: "#E11D48",
                    lineWidth: 4.5,
                    lineCap: "round",
                    lineJoin: "round",
                  }}
                />
              </Mapbox.ShapeSource>
            )}

            {/* LIVE MOVING RIDER VEHICLE MARKER */}
            <Mapbox.PointAnnotation
              id="liveRiderVehiclePin"
              coordinate={riderCoords}
            >
              <View className="items-center">
                <View className="h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-[#E11D48] shadow-xl">
                  <Ionicons name={riderIcon} size={17} color="#FFFFFF" />
                </View>
                <View className="mt-1 rounded-md border border-slate-700 bg-[#090D16]/95 px-1.5 py-0.5">
                  <Text className="text-[9px] font-black uppercase text-white">
                    {displayedVehicle}
                  </Text>
                </View>
              </View>
            </Mapbox.PointAnnotation>

            {/* PICKUP PIN + DISTANCE CALLOUT */}
            {routeOverlay.pickupCoords && (
              <Mapbox.PointAnnotation
                id="pickupMapPin"
                coordinate={routeOverlay.pickupCoords}
              >
                <View className="items-center">
                  {!!routeOverlay.pickupDistanceText && (
                    <View className="mb-1 rounded-lg border border-emerald-500/40 bg-[#090D16]/95 px-2 py-0.5 shadow">
                      <Text className="text-[10px] font-black text-emerald-400">
                        Pickup • {routeOverlay.pickupDistanceText}
                      </Text>
                    </View>
                  )}
                  <View className="h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-[#10B981] shadow">
                    <Ionicons name="radio-button-on" size={12} color="#FFFFFF" />
                  </View>
                </View>
              </Mapbox.PointAnnotation>
            )}

            {/* DROPOFF PIN + DISTANCE CALLOUT */}
            {routeOverlay.dropoffCoords && (
              <Mapbox.PointAnnotation
                id="dropoffMapPin"
                coordinate={routeOverlay.dropoffCoords}
              >
                <View className="items-center">
                  {!!routeOverlay.dropoffDistanceText && (
                    <View className="mb-1 rounded-lg border border-[#E11D48]/40 bg-[#090D16]/95 px-2 py-0.5 shadow">
                      <Text className="text-[10px] font-black text-[#FB7185]">
                        Drop-off • {routeOverlay.dropoffDistanceText}
                      </Text>
                    </View>
                  )}
                  <View className="h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-[#E11D48] shadow">
                    <Ionicons name="location" size={12} color="#FFFFFF" />
                  </View>
                </View>
              </Mapbox.PointAnnotation>
            )}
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
                  ? `Radar active • ${displayedVehicle} live on map`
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

      {/* ACTIVE ACCEPTED ORDER BANNER */}
      {activeOrder && !incomingOrder && (
        <View className="absolute left-4 right-4 top-44 z-20 rounded-2xl border border-emerald-500/40 bg-[#090D16]/95 p-3.5 shadow-2xl">
          <View className="flex-row items-center justify-between gap-2">
            <View className="flex-1">
              <View className="flex-row items-center gap-1.5">
                <View className="h-2 w-2 rounded-full bg-emerald-400" />
                <Text className="text-[10px] font-black uppercase tracking-wider text-emerald-400">
                  Active Order #{activeOrder.id} •{" "}
                  {activeOrder.status || "ACCEPTED"}
                </Text>
              </View>
              <Text
                className="mt-1 text-xs font-bold text-white"
                numberOfLines={1}
              >
                {activeOrder.pickup} → {activeOrder.dropoff}
              </Text>
              <Text className="mt-0.5 text-[11px] font-extrabold text-emerald-400">
                {activeOrder.estimatedEarnings} • {activeOrder.distance}
              </Text>
            </View>

            <TouchableOpacity
              onPress={() => openOrderTracker(activeOrder)}
              className="rounded-xl bg-emerald-500 px-3.5 py-2.5 shadow-lg"
              activeOpacity={0.85}
            >
              <Text className="text-xs font-black text-slate-950">
                Track Order
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* TEST TRIGGER BUTTON */}
      {isOnline && !incomingOrder && !activeOrder && (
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

      {/* NON-BLOCKING INCOMING REQUEST SHEET SO RIDER STAYS ON MAP & SEES MOVEMENT */}
<Modal
  visible={!!incomingOrder}
  animationType="slide"
  transparent
  statusBarTranslucent
  onRequestClose={handleDeclineOrder}
>
  <View className="flex-1 justify-end bg-black/60">
    <View
      className="rounded-t-[30px] border-t border-slate-700 bg-[#090D16]"
      style={{
        paddingBottom: Math.max(insets.bottom + 12, 24),
        maxHeight: "88%",
      }}
    >
      {/* TOP BAR */}
      <View className="px-5 pt-5">
        <View className="mb-4 flex-row items-center justify-between">
          <View className="flex-row items-center gap-2">
            <View className="h-2.5 w-2.5 rounded-full bg-[#E11D48]" />

            <Text className="text-xs font-black uppercase tracking-widest text-white">
              Incoming Delivery
            </Text>
          </View>

          <View className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1.5">
            <Text className="text-sm font-black text-amber-400">
              {timeLeft}s
            </Text>
          </View>
        </View>

        {/* PAYOUT + DISTANCE */}
        <View className="mb-4 rounded-2xl border border-emerald-500/20 bg-[#0D1B19] p-4">
          <View className="flex-row items-center justify-between">
            <View className="flex-1">
              <Text className="mb-1 text-[10px] font-black uppercase tracking-wider text-emerald-400">
                Estimated Rider Earnings
              </Text>

              <Text className="text-3xl font-black text-emerald-400">
                {incomingOrder?.estimatedEarnings}
              </Text>
            </View>

            <View className="items-end">
              <View className="mb-1 flex-row items-center gap-1.5">
                <Ionicons
                  name={getVehicleIconName(
                    incomingOrder?.vehicleType || vehicleType
                  )}
                  size={17}
                  color="#FFFFFF"
                />

                <Text className="text-xs font-black text-white">
                  {normalizeVehicle(
                    incomingOrder?.vehicleType || vehicleType
                  )}
                </Text>
              </View>

              <Text className="text-sm font-bold text-slate-300">
                {incomingOrder?.distance}
              </Text>
            </View>
          </View>
        </View>
      </View>

      {/* ORDER DETAILS */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 12 }}
      >
        {/* ROUTE */}
        <View className="mb-4 rounded-2xl border border-slate-800 bg-[#111B2A] p-4">
          {/* PICKUP */}
          <View className="flex-row items-start">
            <View className="mr-3 mt-1 h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15">
              <Ionicons
                name="radio-button-on"
                size={18}
                color="#10B981"
              />
            </View>

            <View className="flex-1">
              <Text className="mb-1 text-[10px] font-black uppercase tracking-wider text-emerald-400">
                Pickup Location
              </Text>

              <Text
                className="text-sm font-bold leading-5 text-white"
                numberOfLines={3}
              >
                {incomingOrder?.pickup || "Pickup address unavailable"}
              </Text>

              <View className="mt-2 flex-row items-center gap-1.5">
                <Ionicons
                  name="navigate"
                  size={13}
                  color="#34D399"
                />

                <Text className="text-xs font-black text-emerald-400">
                  Rider → Pickup:{" "}
                  {incomingOrder?.pickupDistanceText || "Calculating..."}
                </Text>
              </View>
            </View>
          </View>

          {/* ROUTE CONNECTOR */}
          <View className="ml-[17px] my-2 h-5 border-l-2 border-dashed border-slate-600" />

          {/* DROPOFF */}
          <View className="flex-row items-start">
            <View className="mr-3 mt-1 h-9 w-9 items-center justify-center rounded-xl bg-[#E11D48]/15">
              <Ionicons
                name="location"
                size={18}
                color="#FB7185"
              />
            </View>

            <View className="flex-1">
              <Text className="mb-1 text-[10px] font-black uppercase tracking-wider text-[#FB7185]">
                Drop-off Location
              </Text>

              <Text
                className="text-sm font-bold leading-5 text-white"
                numberOfLines={3}
              >
                {incomingOrder?.dropoff || "Drop-off address unavailable"}
              </Text>

             <View className="mt-2 flex-row items-center gap-1.5">
  <Ionicons
    name="navigate"
    size={13}
    color="#FB7185"
  />

  <Text className="text-xs font-black text-[#FB7185]">
    Pickup → Customer:{" "}
    {incomingOrder?.dropoffDistanceText || "Calculating..."}
  </Text>
</View>
            </View>
          </View>
        </View>

        {/* PACKAGE + CUSTOMER */}
        <View className="mb-4 rounded-2xl border border-slate-800 bg-[#111B2A] p-4">
          <View className="mb-3 flex-row items-center">
            <View className="mr-3 h-9 w-9 items-center justify-center rounded-xl bg-sky-500/15">
              <Ionicons
                name="cube-outline"
                size={18}
                color="#38BDF8"
              />
            </View>

            <View className="flex-1">
              <Text className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                Package
              </Text>

              <Text className="mt-0.5 text-sm font-bold text-white">
                {incomingOrder?.packageType || "Parcel Delivery"}
              </Text>
            </View>
          </View>

          <View className="h-px bg-slate-800" />

          <View className="mt-3 flex-row items-center">
            <View className="mr-3 h-9 w-9 items-center justify-center rounded-xl bg-violet-500/15">
              <Ionicons
                name="person-outline"
                size={18}
                color="#A78BFA"
              />
            </View>

            <View className="flex-1">
              <Text className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                Customer
              </Text>

              <Text className="mt-0.5 text-sm font-bold text-white">
                {incomingOrder?.customerName || "Customer"}
              </Text>

              {!!incomingOrder?.customerPhone && (
                <Text className="mt-0.5 text-xs font-medium text-slate-300">
                  {incomingOrder.customerPhone}
                </Text>
              )}
            </View>
          </View>
        </View>

        {/* OPTIONAL ORDER INSTRUCTIONS */}
        {!!(
          incomingOrder?.raw?.pickup_instructions ||
          incomingOrder?.raw?.pickup_notes ||
          incomingOrder?.raw?.delivery_instructions ||
          incomingOrder?.raw?.dropoff_instructions ||
          incomingOrder?.raw?.special_instructions ||
          incomingOrder?.raw?.notes
        ) && (
          <View className="mb-4 rounded-2xl border border-amber-500/20 bg-amber-500/5 p-3.5">
            <View className="mb-1 flex-row items-center gap-2">
              <Ionicons
                name="information-circle-outline"
                size={16}
                color="#FBBF24"
              />

              <Text className="text-[10px] font-black uppercase tracking-wider text-amber-400">
                Customer Instructions
              </Text>
            </View>

            <Text className="text-xs font-medium leading-5 text-slate-200">
              {String(
                incomingOrder?.raw?.special_instructions ||
                  incomingOrder?.raw?.notes ||
                  incomingOrder?.raw?.pickup_instructions ||
                  incomingOrder?.raw?.pickup_notes ||
                  incomingOrder?.raw?.delivery_instructions ||
                  incomingOrder?.raw?.dropoff_instructions
              )}
            </Text>
          </View>
        )}
      </ScrollView>

      {/* STICKY ACTION BUTTONS */}
      <View className="flex-row gap-3 px-5 pt-2">
        <TouchableOpacity
          onPress={handleDeclineOrder}
          disabled={isActionSubmitting}
          className="flex-1 items-center justify-center rounded-2xl border border-slate-700 bg-[#111B2A] py-4"
          activeOpacity={0.8}
        >
          <Text className="text-xs font-black uppercase tracking-wider text-slate-300">
            Decline
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={handleAcceptOrder}
          disabled={isActionSubmitting}
          className="flex-[2] flex-row items-center justify-center gap-2 rounded-2xl bg-[#E11D48] py-4 shadow-lg"
          activeOpacity={0.85}
        >
          {isActionSubmitting ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Ionicons
              name="checkmark-circle"
              size={19}
              color="#FFFFFF"
            />
          )}

          <Text className="text-xs font-black uppercase tracking-wider text-white">
            {isActionSubmitting ? "Accepting..." : "Accept Order"}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  </View>
</Modal>
    </View>
  );
}
