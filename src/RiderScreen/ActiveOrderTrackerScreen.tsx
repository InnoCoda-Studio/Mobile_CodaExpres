import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Modal,
  TextInput,
  Alert,
  Linking,
  Keyboard,
  Platform,
  ActivityIndicator,
  Animated,
  PanResponder,
  Image,
} from "react-native";
import Mapbox from "@rnmapbox/maps";
import * as Location from "expo-location";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Clipboard from "expo-clipboard";



import apiClient, {
  updateOrderStatus,
  fetchOrderMessages,
  sendOrderMessage,
} from "../api/client";

const token = process.env.EXPO_PUBLIC_MAPBOX_TOKEN;
if (token) Mapbox.setAccessToken(token);

type OrderProp = {
  id?: string | number;
  pickup?: string;
  dropoff?: string;
  distance?: string;
  estimatedEarnings?: string;
  earnings?: string;
  customerName?: string;
  customerPhone?: string;
  customerAvatar?: string;
  receiverName?: string;
  receiverPhone?: string;
  packageType?: string;
  vehicleType?: string;
  status?: string;
  raw?: any;
};

type Props = {
  navigation?: any;
  route?: {
    params?: {
      order?: OrderProp;
      orderId?: string | number;
      raw?: any;
    };
  };
  order?: OrderProp;
  riderVehicleType?: "BICYCLE" | "MOTORCYCLE" | "CAR";
  onBack?: () => void;
};

interface ChatMessage {
  id: string;
  sender: "customer" | "rider";
  senderLabel: string;
  text: string;
  time: string;
  isRead: boolean;
  readAt?: string | null;
}

const CANCEL_REASONS = [
  "Customer not responding",
  "Pickup location inaccessible",
  "Heavy traffic / delay",
  "Personal / vehicle issue",
];

const QUICK_CHAT_REPLIES = [
  "I'm outside / at the gate",
  "Arrived at pickup",
  "On my way to drop-off",
  "Please share your 4-digit PIN",
];

const BROAD_PLACE_VALUES = new Set([
  "lagos",
  "lagos, nigeria",
  "nigeria",
  "pickup location",
  "dropoff location",
  "drop-off location",
  "unknown",
  "n/a",
]);

function isBroadPlaceValue(val: string): boolean {
  const clean = val.trim().toLowerCase();
  return !clean || BROAD_PLACE_VALUES.has(clean);
}

function firstNonEmpty(...values: unknown[]): string {
  for (const val of values) {
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (
        trimmed &&
        trimmed.toLowerCase() !== "null" &&
        trimmed.toLowerCase() !== "undefined"
      ) {
        return trimmed;
      }
    } else if (typeof val === "number" && Number.isFinite(val)) {
      return String(val);
    }
  }
  return "";
}

function normalizeVehicle(rawVehicle: unknown): "BICYCLE" | "MOTORCYCLE" | "CAR" {
  const v = String(rawVehicle || "")
    .trim()
    .toUpperCase();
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

function getVehicleIconName(
  vehicleType?: string
): React.ComponentProps<typeof Ionicons>["name"] {
  const v = normalizeVehicle(vehicleType);
  if (v === "BICYCLE") return "bicycle";
  if (v === "CAR") return "car";
  return "flash";
}

function MessageTicks({ isRead }: { isRead: boolean }) {
  if (isRead) {
    return (
      <Ionicons
        name="checkmark-done"
        size={13}
        color="#34D399"
        style={{ marginLeft: 4 }}
      />
    );
  }
  return (
    <Ionicons
      name="checkmark"
      size={12}
      color="#E2E8F0"
      style={{ marginLeft: 4 }}
    />
  );
}

function parseNumeric(val: unknown, fallback = 0): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : fallback;
  if (typeof val === "string") {
    const cleaned = parseFloat(val.replace(/[^\d.-]/g, ""));
    return Number.isNaN(cleaned) ? fallback : cleaned;
  }
  return fallback;
}

function formatNaira(amount: number): string {
  return `₦${Math.round(amount).toLocaleString("en-NG")}`;
}

function extractAddress(sources: any[], keys: string[], fallback: string): string {
  for (const src of sources) {
    if (!src || typeof src !== "object") continue;
    for (const k of keys) {
      const val = src[k];
      if (typeof val === "string" && val.trim().length > 0) {
        return val.trim();
      }
      if (val && typeof val === "object") {
        const nested = firstNonEmpty(
          val.full_address,
          val.address,
          val.place_name,
          val.street,
          val.name
        );
        if (nested) return nested;
      }
    }
  }
  return fallback;
}

function resolveStreetAndLocation(
  sources: any[],
  kind: "pickup" | "dropoff",
  fallback: string
): string {
  const prefix = kind === "pickup" ? "pickup" : "dropoff";
  const alt = kind === "pickup" ? "origin" : "destination";

  const streetParts: string[] = [];
  const streetKeys = [
    `${prefix}_house_number`,
    `${prefix}_street_number`,
    `${prefix}_street`,
    `${prefix}_street_name`,
    `${prefix}_road`,
    `${prefix}_close`,
    `${prefix}_avenue`,
    `${prefix}_landmark`,
    `${prefix}_area`,
    `${prefix}_estate`,
    `${prefix}_sublocality`,
    `${prefix}_district`,
  ];

  for (const src of sources) {
    if (!src || typeof src !== "object") continue;
    for (const k of streetKeys) {
      const candidate = firstNonEmpty(src[k]);
      if (
        candidate &&
        !streetParts.some((p) => p.toLowerCase() === candidate.toLowerCase())
      ) {
        streetParts.push(candidate);
      }
    }
  }

  const primaryAddr = extractAddress(
    sources,
    [
      `${prefix}_full_address`,
      `${prefix}_formatted_address`,
      `${prefix}_address`,
      `${prefix}_location`,
      prefix,
      `${alt}_address`,
      `${alt}_location`,
      alt,
      `${prefix}_place_name`,
      `${prefix}_name`,
    ],
    ""
  );

  const areaOrCity = extractAddress(
    sources,
    [`${prefix}_lga`, `${prefix}_city`, `${prefix}_state`],
    ""
  );

  if (streetParts.length > 0) {
    const parts = [...streetParts];
    if (
      areaOrCity &&
      !parts.some((p) => p.toLowerCase().includes(areaOrCity.toLowerCase()))
    ) {
      parts.push(areaOrCity);
    }
    if (
      primaryAddr &&
      !isBroadPlaceValue(primaryAddr) &&
      !parts.some((p) => p.toLowerCase().includes(primaryAddr.toLowerCase()))
    ) {
      parts.unshift(primaryAddr);
    } else if (
      primaryAddr &&
      !parts.some((p) => p.toLowerCase().includes(primaryAddr.toLowerCase()))
    ) {
      parts.push(primaryAddr);
    }
    return parts.join(", ");
  }

  return primaryAddr || fallback;
}

function extractCoord(
  raw: any,
  latKeys: string[],
  lngKeys: string[]
): [number, number] | null {
  let lat: number | null = null;
  let lng: number | null = null;

  for (const k of latKeys) {
    const n = parseNumeric(raw?.[k], NaN);
    if (Number.isFinite(n) && Math.abs(n) > 0.0001) {
      lat = n;
      break;
    }
  }
  for (const k of lngKeys) {
    const n = parseNumeric(raw?.[k], NaN);
    if (Number.isFinite(n) && Math.abs(n) > 0.0001) {
      lng = n;
      break;
    }
  }
  return lat !== null && lng !== null ? [lng, lat] : null;
}

function resolveMediaUrl(rawUrl: unknown): string | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (
    !trimmed ||
    trimmed.toLowerCase() === "null" ||
    trimmed.toLowerCase() === "undefined"
  ) {
    return null;
  }
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("file://") ||
    trimmed.startsWith("content://") ||
    trimmed.startsWith("data:image")
  ) {
    return trimmed;
  }
  const baseRoot = String(apiClient.defaults.baseURL || "").replace(
    /\/api\/?$/,
    ""
  );
  if (!baseRoot) return trimmed;
  return trimmed.startsWith("/") ? `${baseRoot}${trimmed}` : `${baseRoot}/${trimmed}`;
}

async function reverseGeocodeCoord(
  coord: [number, number]
): Promise<string | null> {
  if (!token) return null;
  const [lng, lat] = coord;
  try {
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json?types=address,poi,neighborhood,locality&limit=1&access_token=${encodeURIComponent(
      token
    )}`;
    const res = await fetch(url);
    const data = await res.json();
    const feature = data?.features?.[0];
    const resolved = firstNonEmpty(feature?.place_name, feature?.text);
    if (resolved && !isBroadPlaceValue(resolved)) {
      return resolved;
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchRouteLine(
  start: [number, number],
  end: [number, number]
): Promise<GeoJSON.Feature<GeoJSON.LineString>> {
  if (token) {
    try {
      const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${start[0]},${start[1]};${end[0]},${end[1]}?geometries=geojson&overview=full&access_token=${token}`;
      const res = await fetch(url);
      const data = await res.json();
      const geom = data?.routes?.[0]?.geometry;
      if (geom?.coordinates?.length) {
        return {
          type: "Feature",
          properties: {},
          geometry: geom,
        };
      }
    } catch {
      // Fallback to straight segment
    }
  }
  return {
    type: "Feature",
    properties: {},
    geometry: {
      type: "LineString",
      coordinates: [start, end],
    },
  };
}

function parseReadState(rawMsg: any): { isRead: boolean; readAt: string | null } {
  const readAtRaw =
    rawMsg?.read_at ?? rawMsg?.seen_at ?? rawMsg?.read_timestamp ?? null;

  const explicitBool =
    typeof rawMsg?.is_read === "boolean"
      ? rawMsg.is_read
      : typeof rawMsg?.read === "boolean"
      ? rawMsg.read
      : typeof rawMsg?.seen === "boolean"
      ? rawMsg.seen
      : typeof rawMsg?.is_seen === "boolean"
      ? rawMsg.is_seen
      : null;

  const statusStr = String(rawMsg?.status ?? rawMsg?.read_status ?? "")
    .trim()
    .toLowerCase();
  const statusSaysRead =
    statusStr === "read" ||
    statusStr === "seen" ||
    statusStr === "delivered_read";

  const isRead =
    explicitBool !== null ? explicitBool : Boolean(readAtRaw) || statusSaysRead;

  return {
    isRead,
    readAt: readAtRaw ? String(readAtRaw) : null,
  };
}

function SwipeToConfirmSlider({
  label,
  subLabel = "Slide right to confirm",
  accentColor = "#E11D48",
  textColor = "#FFFFFF",
  disabled = false,
  isLoading = false,
  onConfirm,
}: {
  label: string;
  subLabel?: string;
  accentColor?: string;
  textColor?: string;
  disabled?: boolean;
  isLoading?: boolean;
  onConfirm: () => void;
}) {
  const THUMB_SIZE = 50;
  const PADDING = 4;
  const [trackWidth, setTrackWidth] = useState(0);
  const translateX = useRef(new Animated.Value(0)).current;
  const maxSlideRef = useRef(0);
  const onConfirmRef = useRef(onConfirm);
  const disabledRef = useRef(disabled || isLoading);

  useEffect(() => {
    onConfirmRef.current = onConfirm;
  }, [onConfirm]);

  useEffect(() => {
    disabledRef.current = disabled || isLoading;
    if (disabled || isLoading) {
      Animated.spring(translateX, {
        toValue: 0,
        useNativeDriver: false,
      }).start();
    }
  }, [disabled, isLoading, translateX]);

  useEffect(() => {
    maxSlideRef.current = Math.max(0, trackWidth - THUMB_SIZE - PADDING * 2);
  }, [trackWidth]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !disabledRef.current,
      onMoveShouldSetPanResponder: (_, gesture) =>
        !disabledRef.current && Math.abs(gesture.dx) > 4,
      onPanResponderMove: (_, gesture) => {
        if (disabledRef.current) return;
        const max = maxSlideRef.current;
        const clamped = Math.max(0, Math.min(gesture.dx, max));
        translateX.setValue(clamped);
      },
      onPanResponderRelease: (_, gesture) => {
        if (disabledRef.current) return;
        const max = maxSlideRef.current;
        if (max > 0 && gesture.dx >= max * 0.78) {
          Animated.timing(translateX, {
            toValue: max,
            duration: 140,
            useNativeDriver: false,
          }).start(() => {
            onConfirmRef.current();
            setTimeout(() => {
              Animated.spring(translateX, {
                toValue: 0,
                useNativeDriver: false,
              }).start();
            }, 350);
          });
        } else {
          Animated.spring(translateX, {
            toValue: 0,
            bounciness: 6,
            useNativeDriver: false,
          }).start();
        }
      },
    })
  ).current;

  const fillWidth = Animated.add(translateX, THUMB_SIZE + PADDING);

  return (
    <View
      onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
      className="relative mb-3 h-[58px] justify-center overflow-hidden rounded-2xl border border-slate-800 bg-[#111B2A]"
    >
      <Animated.View
        style={{
          width: fillWidth,
          backgroundColor: accentColor,
          opacity: 0.22,
        }}
        className="absolute bottom-0 left-0 top-0 rounded-2xl"
      />

      <View className="items-center px-14" pointerEvents="none">
        <Text className="text-xs font-black uppercase tracking-wider text-white">
          {isLoading ? "Updating..." : label}
        </Text>
        <Text className="mt-0.5 text-[10px] font-semibold text-slate-400">
          {subLabel} →→
        </Text>
      </View>

      <Animated.View
        {...panResponder.panHandlers}
        style={{
          transform: [{ translateX }],
          left: PADDING,
          width: THUMB_SIZE,
          height: THUMB_SIZE,
          backgroundColor: accentColor,
        }}
        className="absolute items-center justify-center rounded-xl shadow-lg"
      >
        {isLoading ? (
          <ActivityIndicator size="small" color={textColor} />
        ) : (
          <Ionicons name="chevron-forward" size={22} color={textColor} />
        )}
      </Animated.View>
    </View>
  );
}

export default function ActiveOrderTrackerScreen({
  navigation,
  route,
  order: orderProp,
  riderVehicleType,
  onBack,
}: Props) {
  const insets = useSafeAreaInsets();
  const cameraRef = useRef<Mapbox.Camera>(null);
  const chatScrollRef = useRef<ScrollView | null>(null);
  const currentUserIdRef = useRef<number | null>(null);
  const fetchingMessagesRef = useRef(false);

  const paramOrder = route?.params?.order;
  const effectiveOrderProp = orderProp ?? paramOrder;

  const handleGoBack = useCallback(() => {
    if (onBack) {
      onBack();
      return;
    }
    if (navigation?.canGoBack?.() && navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    navigation?.navigate?.("RiderTabsMain");
  }, [navigation, onBack]);

  const [syncedOrder, setSyncedOrder] = useState<any>(
    effectiveOrderProp?.raw ??
      route?.params?.raw ??
      effectiveOrderProp ??
      {}
  );

  const [vehicleType, setVehicleType] = useState<
    "BICYCLE" | "MOTORCYCLE" | "CAR"
  >(
    normalizeVehicle(
      effectiveOrderProp?.vehicleType ??
        effectiveOrderProp?.raw?.required_vehicle ??
        effectiveOrderProp?.raw?.vehicle_type ??
        riderVehicleType
    )
  );

  useEffect(() => {
    const nextSeed =
      effectiveOrderProp?.raw ??
      route?.params?.raw ??
      effectiveOrderProp ??
      {};
    setSyncedOrder(nextSeed);

    const propVeh =
      effectiveOrderProp?.vehicleType ??
      effectiveOrderProp?.raw?.required_vehicle ??
      effectiveOrderProp?.raw?.vehicle_type ??
      riderVehicleType;
    if (propVeh) {
      setVehicleType(normalizeVehicle(propVeh));
    }
  }, [effectiveOrderProp, riderVehicleType, route?.params?.raw]);

  useEffect(() => {
    let active = true;
    apiClient
      .get("/auth/users/me/", { timeout: 8000 })
      .then((res) => {
        if (!active) return;
        const u = res.data || {};
        if (u.id) {
          currentUserIdRef.current = Number(u.id);
        }
        if (!effectiveOrderProp?.vehicleType && !riderVehicleType) {
          const rp = u.rider_profile || u.profile || {};
          const found =
            rp.vehicle_type || u.vehicle_type || rp.vehicle || u.vehicle;
          if (found) {
            setVehicleType(normalizeVehicle(found));
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [effectiveOrderProp?.vehicleType, riderVehicleType]);

  const resolvedOrderId = (() => {
    const candidates = [
      syncedOrder?.id,
      effectiveOrderProp?.raw?.id,
      route?.params?.raw?.id,
      effectiveOrderProp?.id,
      paramOrder?.id,
      route?.params?.orderId,
    ];
    for (const c of candidates) {
      const num = Number(c);
      if (Number.isInteger(num) && num > 0) return num;
    }
    return null;
  })();

  const hasRealBackendOrder = resolvedOrderId !== null;

  useEffect(() => {
    let active = true;

    const applyOrderData = (rawData: any) => {
      if (!active || !rawData || typeof rawData !== "object") return;
      const fresh =
        rawData.order && typeof rawData.order === "object"
          ? rawData.order
          : rawData;
      const cust = rawData.customer || fresh.customer;
      const custProf =
        rawData.customer_profile ||
        fresh.customer_profile ||
        cust?.profile ||
        cust?.customer_profile;

      setSyncedOrder((prev: any) => ({
        ...prev,
        ...fresh,
        customer: fresh.customer || cust || prev?.customer,
        customer_profile: custProf || prev?.customer_profile,
        customer_avatar:
          firstNonEmpty(
            fresh.customer_avatar,
            fresh.customer_profile_picture,
            rawData.customer_avatar,
            rawData.customer_profile_picture,
            cust?.profile_picture,
            cust?.avatar,
            custProf?.profile_picture,
            custProf?.avatar,
            prev?.customer_avatar
          ) || undefined,
        customer_name:
          firstNonEmpty(
            fresh.customer_name,
            fresh.pickup_contact_name,
            cust?.full_name,
            prev?.customer_name
          ) || undefined,
        customer_phone:
          firstNonEmpty(
            fresh.customer_phone,
            fresh.pickup_contact_phone,
            cust?.phone_number,
            prev?.customer_phone
          ) || undefined,
      }));

      const foundVeh = fresh.required_vehicle || fresh.vehicle_type;
      if (foundVeh) {
        setVehicleType(normalizeVehicle(foundVeh));
      }
    };

    if (hasRealBackendOrder && resolvedOrderId) {
      apiClient
        .get(`/orders/${resolvedOrderId}/status/`, { timeout: 8000 })
        .then((res) => applyOrderData(res.data))
        .catch(() => {});
    } else {
      apiClient
        .get("/orders/active/", { timeout: 8000 })
        .then((res) => {
          const list = Array.isArray(res.data)
            ? res.data
            : Array.isArray(res.data?.results)
            ? res.data.results
            : Array.isArray(res.data?.orders)
            ? res.data.orders
            : res.data?.id
            ? [res.data]
            : [];
          if (list[0]) applyOrderData(list[0]);
        })
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, [hasRealBackendOrder, resolvedOrderId]);

  const displayOrderId = String(
    resolvedOrderId ?? syncedOrder?.id ?? effectiveOrderProp?.id ?? "CDX-94821"
  );

  const addressSources = [
    syncedOrder,
    effectiveOrderProp?.raw,
    effectiveOrderProp,
    paramOrder?.raw,
    paramOrder,
  ];

  const rawPickupAddress = resolveStreetAndLocation(
    addressSources,
    "pickup",
    "Pickup location"
  );

  const rawDropoffAddress = resolveStreetAndLocation(
    addressSources,
    "dropoff",
    "Drop-off location"
  );

  const [resolvedPickupStreet, setResolvedPickupStreet] = useState<string>("");
  const [resolvedDropoffStreet, setResolvedDropoffStreet] = useState<string>("");

  const pickupCoord =
    extractCoord(
      syncedOrder,
      ["pickup_latitude", "pickup_lat", "origin_lat"],
      ["pickup_longitude", "pickup_lng", "origin_lng"]
    ) ?? [3.505, 6.4698];

  const dropoffCoord = extractCoord(
    syncedOrder,
    ["dropoff_latitude", "dropoff_lat", "destination_lat"],
    ["dropoff_longitude", "dropoff_lng", "destination_lng"]
  );

  useEffect(() => {
    let cancelled = false;
    if (isBroadPlaceValue(rawPickupAddress)) {
      reverseGeocodeCoord(pickupCoord).then((street) => {
        if (!cancelled && street) {
          setResolvedPickupStreet(street);
        }
      });
    } else {
      setResolvedPickupStreet("");
    }
    return () => {
      cancelled = true;
    };
  }, [rawPickupAddress, pickupCoord[0], pickupCoord[1]]);

  useEffect(() => {
    let cancelled = false;
    if (dropoffCoord && isBroadPlaceValue(rawDropoffAddress)) {
      reverseGeocodeCoord(dropoffCoord).then((street) => {
        if (!cancelled && street) {
          setResolvedDropoffStreet(street);
        }
      });
    } else {
      setResolvedDropoffStreet("");
    }
    return () => {
      cancelled = true;
    };
  }, [rawDropoffAddress, dropoffCoord?.[0], dropoffCoord?.[1]]);

  const pickupAddress = resolvedPickupStreet || rawPickupAddress;
  const dropoffAddress = resolvedDropoffStreet || rawDropoffAddress;

  const packageType = String(
    syncedOrder?.package_type ??
      syncedOrder?.packageType ??
      effectiveOrderProp?.packageType ??
      "Parcel Delivery"
  );

  const customerObj =
    syncedOrder?.customer && typeof syncedOrder.customer === "object"
      ? syncedOrder.customer
      : {};

  const customerProfileObj =
    syncedOrder?.customer_profile ??
    customerObj.profile ??
    customerObj.customer_profile ??
    customerObj.user?.profile ??
    {};

  const customerFullName = [
    customerObj.first_name ?? customerObj.user?.first_name,
    customerObj.last_name ?? customerObj.user?.last_name,
  ]
    .filter(Boolean)
    .join(" ")
    .trim();

  const customerName =
    firstNonEmpty(
      syncedOrder?.customer_name,
      effectiveOrderProp?.customerName,
      customerFullName,
      customerObj.full_name,
      customerObj.username,
      syncedOrder?.sender_name,
      syncedOrder?.pickup_contact_name
    ) || "Customer";

  const customerPhone = firstNonEmpty(
    syncedOrder?.customer_phone,
    effectiveOrderProp?.customerPhone,
    customerObj.phone_number,
    customerObj.phone,
    syncedOrder?.sender_phone,
    syncedOrder?.pickup_contact_phone
  );

  const customerAvatarUri = resolveMediaUrl(
    firstNonEmpty(
      effectiveOrderProp?.customerAvatar,
      effectiveOrderProp?.raw?.customer_avatar,
      effectiveOrderProp?.raw?.customer_profile_picture,
      effectiveOrderProp?.raw?.customer?.profile_picture,
      effectiveOrderProp?.raw?.customer?.profile?.profile_picture,
      effectiveOrderProp?.raw?.customer_profile?.profile_picture,
      syncedOrder?.customer_avatar,
      syncedOrder?.customer_profile_picture,
      syncedOrder?.customer_profile_photo,
      syncedOrder?.customer_photo,
      syncedOrder?.customer_image,
      customerObj.profile_picture,
      customerObj.profile_photo,
      customerObj.avatar,
      customerObj.avatar_url,
      customerObj.photo,
      customerObj.image,
      customerProfileObj.profile_picture,
      customerProfileObj.profile_photo,
      customerProfileObj.avatar,
      customerProfileObj.avatar_url,
      customerProfileObj.image
    )
  );

  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);

  useEffect(() => {
    setAvatarLoadFailed(false);
  }, [customerAvatarUri]);

  const receiverName =
    firstNonEmpty(
      syncedOrder?.receiver_name,
      effectiveOrderProp?.receiverName,
      syncedOrder?.dropoff_contact_name,
      syncedOrder?.recipient_name,
      customerName
    ) || "Receiver";

  const receiverPhone = firstNonEmpty(
    syncedOrder?.receiver_phone,
    effectiveOrderProp?.receiverPhone,
    syncedOrder?.dropoff_contact_phone,
    syncedOrder?.recipient_phone,
    customerPhone
  );

  const initialBackendStatus = String(
    syncedOrder?.status || effectiveOrderProp?.status || ""
  ).toUpperCase();
  const initialStage: "to_pickup" | "to_dropoff" | "completed" =
    initialBackendStatus === "COMPLETED"
      ? "completed"
      : ["IN_TRANSIT", "ARRIVED_DROPOFF", "PICKED_UP"].includes(
          initialBackendStatus
        )
      ? "to_dropoff"
      : "to_pickup";

  const [deliveryStage, setDeliveryStage] = useState<
    "to_pickup" | "to_dropoff" | "completed"
  >(initialStage);

  useEffect(() => {
    setDeliveryStage(initialStage);
  }, [initialStage]);

  const [showFareBreakdown, setShowFareBreakdown] = useState(false);
  const [pinModalVisible, setPinModalVisible] = useState(false);
  const [chatModalVisible, setChatModalVisible] = useState(false);
  const [enteredPin, setEnteredPin] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [cancelModalVisible, setCancelModalVisible] = useState(false);
  const [selectedCancelReason, setSelectedCancelReason] = useState<string>(
    CANCEL_REASONS[0]
  );
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelRequestSent, setCancelRequestSent] = useState(
    Boolean(syncedOrder?.cancellation_requested)
  );

  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState("");
  const [sendingMsg, setSendingMsg] = useState(false);
  const [inputHeight, setInputHeight] = useState(42);
  const sendingMsgRef = useRef(false);

  const sheetDragY = useRef(new Animated.Value(0)).current;
  const sheetOffsetRef = useRef(0);
  const [sheetMinimized, setSheetMinimized] = useState(false);
  const MAX_SHEET_PULL = 260;

  const animateSheetTo = useCallback(
    (minimize: boolean) => {
      const target = minimize ? MAX_SHEET_PULL : 0;
      sheetOffsetRef.current = target;
      setSheetMinimized(minimize);
      Animated.spring(sheetDragY, {
        toValue: target,
        useNativeDriver: true,
        bounciness: 4,
      }).start();
    },
    [sheetDragY]
  );

  const sheetHandlePanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 4,
      onPanResponderMove: (_, g) => {
        const next = Math.max(
          0,
          Math.min(sheetOffsetRef.current + g.dy, MAX_SHEET_PULL)
        );
        sheetDragY.setValue(next);
      },
      onPanResponderRelease: (_, g) => {
        const rawNext = sheetOffsetRef.current + g.dy;
        const minimize =
          g.vy < -0.5
            ? false
            : g.vy > 0.5
            ? true
            : rawNext > MAX_SHEET_PULL * 0.45;
        animateSheetTo(minimize);
      },
    })
  ).current;

  const rawCustomerPay = [
    syncedOrder?.total_fare,
    syncedOrder?.customer_fare,
    syncedOrder?.total_amount,
    syncedOrder?.price,
    syncedOrder?.estimated_earnings,
    syncedOrder?.earnings,
    effectiveOrderProp?.estimatedEarnings,
    effectiveOrderProp?.earnings,
    syncedOrder?.base_earnings,
  ].find((v) => parseNumeric(v, 0) > 0);

  const customerTotalFare = parseNumeric(rawCustomerPay, 0);
  const baseFare = parseNumeric(syncedOrder?.base_earnings, customerTotalFare);
  const waitingFee = parseNumeric(
    syncedOrder?.waiting_fee ?? syncedOrder?.demurrage_fee,
    0
  );
  const surgeFee = parseNumeric(syncedOrder?.surge_fee, 0);
  const commissionRate = parseNumeric(syncedOrder?.commission_rate, 0.12);
  const platformFee = Math.round(customerTotalFare * commissionRate);
  const netRiderPayout = Math.max(0, customerTotalFare - platformFee);

  const distKm = Math.max(
    0.1,
    parseNumeric(
      syncedOrder?.distance_km ??
        syncedOrder?.distance ??
        effectiveOrderProp?.distance,
      1.0
    )
  );
  const customerRatePerKm = Math.round(customerTotalFare / distKm);

  const [riderCoord, setRiderCoord] = useState<[number, number]>(pickupCoord);
  const [routeFeature, setRouteFeature] =
    useState<GeoJSON.Feature<GeoJSON.LineString> | null>(null);

  useEffect(() => {
    const targetDest =
      deliveryStage === "to_pickup" ? pickupCoord : dropoffCoord;
    if (!targetDest) {
      setRouteFeature(null);
      return;
    }
    let cancelled = false;
    fetchRouteLine(riderCoord, targetDest).then((feat) => {
      if (!cancelled) setRouteFeature(feat);
    });
    return () => {
      cancelled = true;
    };
  }, [deliveryStage, dropoffCoord, pickupCoord, riderCoord]);

  useEffect(() => {
    if (deliveryStage === "completed") return;
    let active = true;
    let watcher: Location.LocationSubscription | null = null;

    const pushLocation = async (lat: number, lng: number) => {
      if (!active) return;
      const nextCoord: [number, number] = [lng, lat];
      setRiderCoord(nextCoord);
      cameraRef.current?.setCamera({
        centerCoordinate: nextCoord,
        animationDuration: 500,
      });

      try {
        await apiClient.patch(
          "/orders/location/",
          { latitude: lat, longitude: lng, is_available: true },
          { timeout: 8000 }
        );
      } catch (err) {
        console.log("Rider GPS push note:", err);
      }
    };

    const startTracking = async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== "granted") return;

        const current = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        await pushLocation(current.coords.latitude, current.coords.longitude);

        watcher = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.Balanced,
            timeInterval: 4000,
            distanceInterval: 10,
          },
          (loc) => {
            pushLocation(loc.coords.latitude, loc.coords.longitude);
          }
        );
      } catch (err) {
        console.log("Rider location watcher error:", err);
      }
    };

    startTracking();

    return () => {
      active = false;
      if (watcher) {
        watcher.remove();
      }
    };
  }, [deliveryStage]);

  useEffect(() => {
    const showEvent =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

    const showSub = Keyboard.addListener(showEvent, (e) => {
      const h = e.endCoordinates?.height || 0;
      setKeyboardHeight(h);
      setTimeout(() => {
        chatScrollRef.current?.scrollToEnd({ animated: true });
      }, 120);
    });

    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const effectiveKeyboardOffset = Math.max(
    0,
    keyboardHeight - (Platform.OS === "android" ? insets.bottom : 0)
  );

  const markMessagesAsRead = useCallback(async () => {
    if (!hasRealBackendOrder || !resolvedOrderId) return;

    setMessages((prev) =>
      prev.map((m) =>
        m.sender === "customer" && !m.isRead
          ? { ...m, isRead: true, readAt: new Date().toISOString() }
          : m
      )
    );

    try {
      await apiClient.post(
        `/orders/${resolvedOrderId}/messages/mark-read/`,
        { reader_role: "rider" },
        { timeout: 8000 }
      );
    } catch (err: any) {
      const status = err?.response?.status;
      if (status && status !== 404 && status !== 405) {
        console.log(
          "Mark read sync error:",
          status,
          err?.response?.data || err?.message
        );
      }
    }
  }, [hasRealBackendOrder, resolvedOrderId]);

  const fetchMessages = useCallback(async () => {
    if (!hasRealBackendOrder || !resolvedOrderId || fetchingMessagesRef.current) {
      return;
    }
    fetchingMessagesRef.current = true;
    try {
      const data = await fetchOrderMessages(resolvedOrderId);
      const list = Array.isArray(data)
        ? data
        : Array.isArray(data?.results)
        ? data.results
        : Array.isArray(data?.messages)
        ? data.messages
        : [];

      const mapped: ChatMessage[] = list.map((m: any) => {
        const senderRole = String(
          m.sender_role ?? m.role ?? m.sender_type ?? ""
        )
          .trim()
          .toUpperCase();
        const senderId =
          m.sender_id ??
          (typeof m.sender === "object" ? m.sender?.id : m.sender);

        const isRider =
          senderRole === "RIDER" ||
          senderRole === "DRIVER" ||
          Boolean(m.is_rider) ||
          (currentUserIdRef.current !== null &&
            senderId !== undefined &&
            Number(senderId) === currentUserIdRef.current);

        let timeLabel = "";
        if (m.created_at) {
          const dt = new Date(m.created_at);
          if (!Number.isNaN(dt.getTime())) {
            timeLabel = dt.toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            });
          }
        }

        const { isRead, readAt } = parseReadState(m);

        return {
          id: String(m.id ?? Math.random()),
          sender: isRider ? "rider" : "customer",
          senderLabel: isRider ? "You (Rider)" : customerName,
          text: String(m.message_text ?? m.text ?? m.message ?? ""),
          time: timeLabel || "Now",
          isRead,
          readAt,
        };
      });

      setMessages(mapped);

      const hasUnreadFromCustomer = mapped.some(
        (msg) => msg.sender === "customer" && !msg.isRead
      );
      if (chatModalVisible && hasUnreadFromCustomer) {
        await markMessagesAsRead();
      }
    } catch (err: any) {
      console.log(
        "Fetch order messages error:",
        err?.response?.status,
        err?.response?.data || err?.message
      );
    } finally {
      fetchingMessagesRef.current = false;
    }
  }, [
    chatModalVisible,
    customerName,
    hasRealBackendOrder,
    markMessagesAsRead,
    resolvedOrderId,
  ]);

  useEffect(() => {
    if (!hasRealBackendOrder) return;
    fetchMessages();
    const intervalMs = chatModalVisible ? 2500 : 4000;
    const timer = setInterval(fetchMessages, intervalMs);
    return () => clearInterval(timer);
  }, [chatModalVisible, fetchMessages, hasRealBackendOrder]);

  const handleOpenChat = () => {
    setChatModalVisible(true);
    markMessagesAsRead();
    fetchMessages();
    setTimeout(() => {
      chatScrollRef.current?.scrollToEnd({ animated: false });
    }, 120);
  };

  const handleCallPhone = (phone: string, label: string) => {
    if (!phone) {
      Alert.alert("No Phone Number", `${label} phone number is unavailable.`);
      return;
    }
    Linking.openURL(`tel:${phone}`).catch(() => {
      Alert.alert("Call Failed", "Unable to open device dialer.");
    });
  };



const handleOpenExternalMaps = async () => {
  const isPickupStage =
    String(deliveryStage || "").trim().toLowerCase() === "to_pickup";

  const rawCoord = isPickupStage
    ? pickupCoord
    : dropoffCoord || pickupCoord;

  const destLabel = String(
    (isPickupStage ? pickupAddress : dropoffAddress) ||
      pickupAddress ||
      "Lagos, Nigeria"
  ).trim();

  const hasValidCoords =
    Array.isArray(rawCoord) &&
    rawCoord.length >= 2 &&
    Number.isFinite(Number(rawCoord[0])) &&
    Number.isFinite(Number(rawCoord[1])) &&
    Math.abs(Number(rawCoord[1])) > 0.0001 &&
    Math.abs(Number(rawCoord[0])) > 0.0001;

  const destLng = hasValidCoords ? Number(rawCoord[0]) : null;
  const destLat = hasValidCoords ? Number(rawCoord[1]) : null;

  // If coordinates are missing, geocode destLabel via Mapbox first
  let resolvedLat = destLat;
  let resolvedLng = destLng;
  const mapboxToken = process.env.EXPO_PUBLIC_MAPBOX_TOKEN;

  if ((resolvedLat === null || resolvedLng === null) && destLabel && mapboxToken) {
    try {
      const q = encodeURIComponent(
        destLabel.toLowerCase().includes("lagos")
          ? destLabel
          : `${destLabel}, Lagos, Nigeria`
      );
      const res = await fetch(
        `https://api.mapbox.com/geocoding/v5/mapbox.places/${q}.json?access_token=${encodeURIComponent(
          mapboxToken
        )}&country=ng&limit=1`
      );
      const data = await res.json();
      const center = data?.features?.[0]?.center;
      if (Array.isArray(center) && center.length >= 2) {
        resolvedLng = Number(center[0]);
        resolvedLat = Number(center[1]);
      }
    } catch {
      // Keep null and fall back to address search
    }
  }

  const isBicycle =
    String(vehicleType || riderVehicleType || "").trim().toUpperCase() ===
    "BICYCLE";

  const hasResolvedCoords =
    typeof resolvedLat === "number" &&
    typeof resolvedLng === "number" &&
    Number.isFinite(resolvedLat) &&
    Number.isFinite(resolvedLng);

  const webDirMode = isBicycle ? "bicycling" : "driving";
  const appleDirFlag = isBicycle ? "w" : "d";
  const androidNavMode = isBicycle ? "&mode=b" : "&mode=d";

  const urlsToTry: string[] = [];

  if (hasResolvedCoords) {
    if (Platform.OS === "ios") {
      urlsToTry.push(
        `comgooglemaps://?daddr=${resolvedLat},${resolvedLng}&directionsmode=${webDirMode}`,
        `maps://?daddr=${resolvedLat},${resolvedLng}&dirflg=${appleDirFlag}`,
        `waze://?ll=${resolvedLat},${resolvedLng}&navigate=yes`,
        `https://www.google.com/maps/dir/?api=1&destination=${resolvedLat},${resolvedLng}&travelmode=${webDirMode}`
      );
    } else {
      urlsToTry.push(
        `google.navigation:q=${resolvedLat},${resolvedLng}${androidNavMode}`,
        `https://www.google.com/maps/dir/?api=1&destination=${resolvedLat},${resolvedLng}&travelmode=${webDirMode}`,
        `waze://?ll=${resolvedLat},${resolvedLng}&navigate=yes`
      );
    }
  } else {
    const encodedQuery = encodeURIComponent(destLabel);
    urlsToTry.push(
      `https://www.google.com/maps/search/?api=1&query=${encodedQuery}`
    );
  }

  for (const url of urlsToTry) {
    try {
      await Linking.openURL(url);
      return;
    } catch {
      // Try next URL in chain
    }
  }

  const coordText = hasResolvedCoords
    ? ` (${resolvedLat!.toFixed(5)}, ${resolvedLng!.toFixed(5)})`
    : "";

  Alert.alert(
    "Navigation Fallback",
    `Could not open a maps app automatically.\nDestination: ${destLabel}${coordText}`,
    [
      {
        text: "Copy Address & Coords",
        onPress: async () => {
          await Clipboard.setStringAsync(`${destLabel}${coordText}`);
          Alert.alert("Copied", "Destination copied to clipboard.");
        },
      },
      {
        text: "Open Web Maps",
        onPress: () =>
          Linking.openURL(
            `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
              destLabel
            )}`
          ),
      },
      { text: "Close", style: "cancel" },
    ]
  );
};



  const handleSendMessage = async (overrideText?: string) => {
    const trimmed = (overrideText ?? inputText).trim();
    if (!trimmed || sendingMsgRef.current) return;

    if (!hasRealBackendOrder || !resolvedOrderId) {
      Alert.alert(
        "Chat Unavailable",
        "This order is not connected to the messaging server yet."
      );
      return;
    }

    sendingMsgRef.current = true;
    setSendingMsg(true);

    const tempId = `temp-${Date.now()}`;
    const optimisticMsg: ChatMessage = {
      id: tempId,
      sender: "rider",
      senderLabel: "You (Rider)",
      text: trimmed,
      time: new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
      isRead: false,
      readAt: null,
    };

    setMessages((prev) => [...prev, optimisticMsg]);
    if (!overrideText) {
      setInputText("");
      setInputHeight(42);
    }

    setTimeout(() => {
      chatScrollRef.current?.scrollToEnd({ animated: true });
    }, 80);

    try {
      await sendOrderMessage(resolvedOrderId, trimmed);
      await fetchMessages();
    } catch (err: any) {
      console.log(
        "Send message error:",
        err?.response?.status,
        err?.response?.data || err?.message
      );
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      if (!overrideText) setInputText(trimmed);
      Alert.alert(
        "Message Not Delivered",
        err?.response?.data?.detail ||
          err?.response?.data?.error ||
          "Could not send message right now."
      );
    } finally {
      sendingMsgRef.current = false;
      setSendingMsg(false);
    }
  };

  const handleConfirmPickup = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      if (hasRealBackendOrder && resolvedOrderId) {
        const updated = await updateOrderStatus(resolvedOrderId, "IN_TRANSIT");
        const orderObj = updated?.order || updated;
        if (orderObj && typeof orderObj === "object") {
          setSyncedOrder((prev: any) => ({ ...prev, ...orderObj }));
        }
      }
      setDeliveryStage("to_dropoff");
    } catch (err: any) {
      Alert.alert(
        "Status Update Failed",
        err?.response?.data?.error ||
          err?.response?.data?.detail ||
          "Could not mark package as picked up."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const submitOrderCancellation = async (reason: string) => {
    if (isCancelling) return;
    setIsCancelling(true);

    const isPostPickup = deliveryStage === "to_dropoff";

    try {
      if (hasRealBackendOrder && resolvedOrderId) {
        if (isPostPickup) {
          await apiClient.patch(
            `/orders/${resolvedOrderId}/status/`,
            {
              action: "REQUEST_CANCELLATION",
              cancellation_requested: true,
              cancel_reason: reason,
              reason,
            },
            { timeout: 10000 }
          );
          setCancelRequestSent(true);
          setCancelModalVisible(false);
          Alert.alert(
            "Cancellation Request Sent",
            "Since you already collected the item, the customer must accept this cancellation request before the order cancels."
          );
          return;
        }

        await apiClient.patch(
          `/orders/${resolvedOrderId}/status/`,
          { status: "CANCELLED", reason, cancel_reason: reason },
          { timeout: 10000 }
        );
      }

      setCancelModalVisible(false);
      handleGoBack();
    } catch (err: any) {
      const status = err?.response?.status;
      const serverMsg =
        err?.response?.data?.error ||
        err?.response?.data?.detail ||
        err?.response?.data?.message ||
        (status === 400
          ? "This order cannot be cancelled in its current status."
          : "Could not process cancellation request.");

      Alert.alert("Cancellation Notice", String(serverMsg));
    } finally {
      setIsCancelling(false);
    }
  };

  const handleCancelPress = () => {
    if (deliveryStage === "completed") return;
    setCancelModalVisible(true);
  };

  const handleVerifyPin = async () => {
    if (enteredPin.length !== 4) {
      Alert.alert(
        "Invalid PIN",
        "Please enter the 4-digit confirmation code provided by the customer."
      );
      return;
    }

    if (isSubmitting) return;
    setIsSubmitting(true);

    try {
      if (hasRealBackendOrder && resolvedOrderId) {
        await updateOrderStatus(resolvedOrderId, "COMPLETED", enteredPin);
      }

      Keyboard.dismiss();
      setPinModalVisible(false);
      setEnteredPin("");
      setDeliveryStage("completed");

      Alert.alert(
        "Delivery Completed!",
        `Customer paid ${formatNaira(customerTotalFare)}. Net rider payout: ${formatNaira(netRiderPayout)}.`,
        [{ text: "Back to Dashboard", onPress: handleGoBack }]
      );
    } catch (err: any) {
      Alert.alert(
        "PIN Verification Failed",
        err?.response?.data?.error ||
          err?.response?.data?.detail ||
          "Incorrect PIN. Please ask the customer for their 4-digit code."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const unreadFromCustomerCount = messages.filter(
    (m) => m.sender === "customer" && !m.isRead
  ).length;
  const latestMessage = messages.length > 0 ? messages[messages.length - 1] : null;
  const riderVehicleIcon = getVehicleIconName(vehicleType);

  return (
    <View className="flex-1 bg-[#06090F]">
      {/* MAPBOX BACKGROUND WITH LIVE ROUTE LINE & MARKERS */}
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
                centerCoordinate: riderCoord,
                zoomLevel: 14,
              }}
            />

            {routeFeature && (
              <Mapbox.ShapeSource id="activeTripRouteSource" shape={routeFeature}>
                <Mapbox.LineLayer
                  id="activeTripRouteLayer"
                  style={{
                    lineColor:
                      deliveryStage === "to_pickup" ? "#10B981" : "#E11D48",
                    lineWidth: 4.5,
                    lineCap: "round",
                    lineJoin: "round",
                  }}
                />
              </Mapbox.ShapeSource>
            )}

            <Mapbox.PointAnnotation id="pickupPoint" coordinate={pickupCoord}>
              <View className="h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-emerald-500">
                <Ionicons name="radio-button-on" size={12} color="#FFFFFF" />
              </View>
            </Mapbox.PointAnnotation>

            {dropoffCoord && (
              <Mapbox.PointAnnotation
                id="dropoffPoint"
                coordinate={dropoffCoord}
              >
                <View className="h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-[#E11D48]">
                  <Ionicons name="location" size={12} color="#FFFFFF" />
                </View>
              </Mapbox.PointAnnotation>
            )}

            <Mapbox.PointAnnotation id="rider-marker" coordinate={riderCoord}>
              <View className="h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-[#E11D48] shadow-xl">
                <Ionicons
                  name={riderVehicleIcon}
                  size={18}
                  color="#FFFFFF"
                />
              </View>
            </Mapbox.PointAnnotation>
          </Mapbox.MapView>
        ) : (
          <View className="flex-1 items-center justify-center">
            <Text className="text-xs text-slate-500">Mapbox Token Missing</Text>
          </View>
        )}
      </View>

      {/* TOP HEADER */}
      <View
        className="absolute left-4 right-4 z-20 flex-row items-center justify-between rounded-2xl border border-slate-800 bg-[#090D16]/95 px-4 py-3 shadow-2xl"
        style={{ top: insets.top + 8 }}
      >
        <TouchableOpacity
          onPress={handleGoBack}
          className="h-9 w-9 items-center justify-center rounded-full border border-slate-800 bg-slate-900"
          activeOpacity={0.8}
        >
          <Ionicons name="arrow-back" size={18} color="#FFFFFF" />
        </TouchableOpacity>

        <View className="mx-3 flex-1 items-center">
          <Text className="text-xs font-black uppercase tracking-wider text-white">
            {deliveryStage === "to_pickup"
              ? "Heading to Pickup"
              : deliveryStage === "completed"
              ? "Delivery Completed"
              : "Heading to Drop-off"}
          </Text>
          <Text className="text-[10px] text-slate-400">
            Order #{displayOrderId} • {distKm.toFixed(1)} km • {vehicleType}
          </Text>
        </View>

        {deliveryStage !== "completed" ? (
          <TouchableOpacity
            onPress={handleCancelPress}
            className="h-9 w-9 items-center justify-center rounded-full border border-rose-500/30 bg-rose-500/10"
            activeOpacity={0.8}
          >
            <Ionicons name="close" size={16} color="#FB7185" />
          </TouchableOpacity>
        ) : (
          <View className="h-9 w-9" />
        )}
      </View>

      {/* FLEXIBLE DRAGGABLE BOTTOM ACTIVE ORDER SHEET */}
      <Animated.View
        style={{
          transform: [{ translateY: sheetDragY }],
          maxHeight: "74%",
        }}
        className="absolute bottom-0 left-0 right-0 z-20 rounded-t-[32px] border-t border-slate-800 bg-[#090D16] px-5 pt-3"
      >
        <View className="mb-3 flex-row items-center justify-between">
          <View className="w-16" />

          <View
            {...sheetHandlePanResponder.panHandlers}
            className="flex-1 items-center py-1"
          >
            <View className="h-1.5 w-12 rounded-full bg-slate-700" />
            <Text className="mt-1 text-[9px] font-bold uppercase tracking-wider text-slate-500">
              {sheetMinimized ? "Drag up for details" : "Drag down for map"}
            </Text>
          </View>

          <TouchableOpacity
            onPress={() => animateSheetTo(!sheetMinimized)}
            className="rounded-full border border-slate-800 bg-[#111B2A] px-2.5 py-1"
            activeOpacity={0.8}
          >
            <Text className="text-[9px] font-extrabold uppercase text-sky-400">
              {sheetMinimized ? "Details" : "Map"}
            </Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          contentContainerStyle={{
            paddingBottom: Math.max(insets.bottom + 20, 30),
          }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* CUSTOMER PAYMENT & FARE BREAKDOWN CARD */}
          <View className="mb-4 rounded-2xl border border-slate-800 bg-[#111B2A] p-4">
            <TouchableOpacity
              onPress={() => setShowFareBreakdown((prev) => !prev)}
              className="flex-row items-center justify-between"
              activeOpacity={0.8}
            >
              <View>
                <View className="flex-row items-center gap-1.5">
                  <Text className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Customer Pays
                  </Text>
                  <View className="rounded bg-emerald-500/15 px-1.5 py-0.5">
                    <Text className="text-[9px] font-black text-emerald-400">
                      ₦{customerRatePerKm}/km
                    </Text>
                  </View>
                </View>
                <Text className="mt-0.5 text-xl font-black text-emerald-400">
                  {formatNaira(customerTotalFare)}
                </Text>
              </View>

              <View className="items-end">
                <Text className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Package
                </Text>
                <Text
                  className="mt-0.5 text-xs font-bold text-white"
                  numberOfLines={1}
                >
                  {packageType}
                </Text>
                <View className="mt-1 flex-row items-center gap-1">
                  <Text className="text-[10px] font-bold text-sky-400">
                    {showFareBreakdown ? "Hide breakdown" : "Fare breakdown"}
                  </Text>
                  <Ionicons
                    name={showFareBreakdown ? "chevron-up" : "chevron-down"}
                    size={12}
                    color="#38BDF8"
                  />
                </View>
              </View>
            </TouchableOpacity>

            {showFareBreakdown && (
              <View className="mt-3 gap-1.5 border-t border-slate-800 pt-3">
                <View className="flex-row justify-between">
                  <Text className="text-xs text-slate-400">Base Fare</Text>
                  <Text className="text-xs font-bold text-white">
                    {formatNaira(baseFare)}
                  </Text>
                </View>

                {surgeFee > 0 && (
                  <View className="flex-row justify-between">
                    <Text className="text-xs text-slate-400">
                      Surge / Traffic Adjustment
                    </Text>
                    <Text className="text-xs font-bold text-emerald-400">
                      +{formatNaira(surgeFee)}
                    </Text>
                  </View>
                )}

                {waitingFee > 0 && (
                  <View className="flex-row justify-between">
                    <Text className="text-xs text-slate-400">
                      Waiting / Demurrage Fee
                    </Text>
                    <Text className="text-xs font-bold text-emerald-400">
                      +{formatNaira(waitingFee)}
                    </Text>
                  </View>
                )}

                <View className="flex-row justify-between border-t border-slate-800/80 pt-1.5">
                  <Text className="text-xs font-extrabold text-white">
                    Total Customer Payment
                  </Text>
                  <Text className="text-xs font-black text-emerald-400">
                    {formatNaira(customerTotalFare)}
                  </Text>
                </View>

                <View className="flex-row justify-between">
                  <Text className="text-xs text-slate-400">
                    Platform Deduction ({Math.round(commissionRate * 100)}%)
                  </Text>
                  <Text className="text-xs font-bold text-rose-400">
                    -{formatNaira(platformFee)}
                  </Text>
                </View>

                <View className="flex-row justify-between">
                  <Text className="text-xs text-slate-400">
                    Estimated Net Payout
                  </Text>
                  <Text className="text-xs font-bold text-slate-200">
                    {formatNaira(netRiderPayout)}
                  </Text>
                </View>
              </View>
            )}
          </View>

          {/* CUSTOMER PROFILE PICTURE, CONTACTS & LIVE CHAT PREVIEW */}
          <View className="mb-4 rounded-2xl border border-slate-800 bg-[#111B2A] p-4">
            <View className="flex-row items-center justify-between">
              <View className="flex-1 flex-row items-center gap-3 pr-2">
                {customerAvatarUri && !avatarLoadFailed ? (
                  <Image
                    source={{ uri: customerAvatarUri }}
                    className="h-12 w-12 rounded-full border-2 border-[#E11D48] bg-slate-900"
                    resizeMode="cover"
                    onError={() => setAvatarLoadFailed(true)}
                  />
                ) : (
                  <View className="h-12 w-12 items-center justify-center rounded-full border border-slate-800 bg-slate-900">
                    <Ionicons name="person" size={20} color="#E11D48" />
                  </View>
                )}
                <View className="flex-1">
                  <Text className="text-[9px] font-bold uppercase text-slate-400">
                    The Sender
                  </Text>
                  <Text
                    className="text-sm font-extrabold text-white"
                    numberOfLines={1}
                  >
                    {customerName}
                  </Text>
                  <Text className="text-[11px] font-semibold text-slate-300">
                    {customerPhone || "No phone provided"}
                  </Text>
                </View>
              </View>

              <View className="flex-row gap-2">
                <TouchableOpacity
                  onPress={() => handleCallPhone(customerPhone, "Customer")}
                  className="h-10 w-10 items-center justify-center rounded-xl bg-emerald-500 shadow-lg"
                  activeOpacity={0.8}
                >
                  <Ionicons name="call" size={18} color="#FFFFFF" />
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handleOpenChat}
                  className="relative h-10 w-10 items-center justify-center rounded-xl bg-sky-500 shadow-lg"
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name="chatbubble-ellipses"
                    size={18}
                    color="#FFFFFF"
                  />
                  {unreadFromCustomerCount > 0 ? (
                    <View className="absolute -right-1 -top-1 h-4 min-w-[16px] items-center justify-center rounded-full bg-[#E11D48] px-1">
                      <Text className="text-[9px] font-black text-white">
                        {unreadFromCustomerCount}
                      </Text>
                    </View>
                  ) : null}
                </TouchableOpacity>
              </View>
            </View>

            <TouchableOpacity
              onPress={handleOpenChat}
              activeOpacity={0.85}
              className="mt-3 flex-row items-center justify-between rounded-xl border border-slate-800/90 bg-[#090D16] px-3 py-2.5"
            >
              <View className="flex-1 pr-2">
                <Text className="text-[9px] font-bold uppercase text-sky-400">
                  {latestMessage
                    ? `${latestMessage.senderLabel} • ${latestMessage.time}`
                    : "Live Order Chat"}
                </Text>
                <Text
                  className="mt-0.5 text-xs text-slate-200"
                  numberOfLines={1}
                >
                  {latestMessage
                    ? latestMessage.text
                    : "Tap to message or view chat with customer"}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={15} color="#94A3B8" />
            </TouchableOpacity>

            <View className="mt-3 flex-row items-center justify-between border-t border-slate-800/80 pt-3">
              <View className="flex-1 pr-2">
                <Text className="text-[9px] font-bold uppercase text-slate-400">
                  Receiver / Drop-off Contact
                </Text>
                <Text
                  className="text-xs font-extrabold text-white"
                  numberOfLines={1}
                >
                  {receiverName}
                </Text>
                <Text className="text-[11px] font-semibold text-sky-300">
                  {receiverPhone || customerPhone || "No receiver phone"}
                </Text>
              </View>

              <TouchableOpacity
                onPress={() =>
                  handleCallPhone(
                    receiverPhone || customerPhone,
                    "Receiver"
                  )
                }
                className="flex-row items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 py-2"
                activeOpacity={0.8}
              >
                <Ionicons name="call-outline" size={14} color="#34D399" />
                <Text className="text-[11px] font-extrabold text-emerald-400">
                  Call Receiver
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* ROUTE STEPS & EXTERNAL NAVIGATION */}
          <View className="mb-4 rounded-2xl border border-slate-800 bg-[#111B2A] p-4">
            <View className="mb-3 flex-row items-center">
              <View
                className={`mr-3 h-3 w-3 rounded-full ${
                  deliveryStage === "to_pickup"
                    ? "bg-emerald-500"
                    : "bg-slate-600"
                }`}
              />
              <View className="flex-1">
                <Text className="text-[10px] font-bold uppercase text-slate-400">
                  Pickup Location
                </Text>
                <Text
                  className="text-xs font-bold text-white"
                  numberOfLines={2}
                >
                  {pickupAddress}
                </Text>
              </View>
            </View>

            <View className="mb-4 flex-row items-center">
              <View
                className={`mr-3 h-3 w-3 rounded-full ${
                  deliveryStage === "to_dropoff"
                    ? "bg-[#E11D48]"
                    : "bg-slate-600"
                }`}
              />
              <View className="flex-1">
                <Text className="text-[10px] font-bold uppercase text-slate-400">
                  Drop-off Location
                </Text>
                <Text
                  className="text-xs font-bold text-white"
                  numberOfLines={2}
                >
                  {dropoffAddress}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              onPress={handleOpenExternalMaps}
              className="flex-row items-center justify-center gap-2 rounded-xl border border-slate-800 bg-[#090D16] py-3"
              activeOpacity={0.8}
            >
              <Ionicons name="navigate" size={16} color="#38BDF8" />
              <Text className="text-xs font-extrabold text-sky-400">
                Navigate to{" "}
                {deliveryStage === "to_pickup" ? "Pickup" : "Drop-off"}
              </Text>
            </TouchableOpacity>
          </View>

          {/* STAGE ACTION CONTROLS */}
          {deliveryStage === "to_pickup" && (
            <SwipeToConfirmSlider
              label="Confirm Package Picked Up"
              subLabel="Slide right at pickup"
              accentColor="#E11D48"
              isLoading={isSubmitting}
              onConfirm={handleConfirmPickup}
            />
          )}

          {deliveryStage === "to_dropoff" && (
            <>
              <SwipeToConfirmSlider
                label="Complete Delivery (Enter PIN)"
                subLabel="Slide right at drop-off"
                accentColor="#10B981"
                textColor="#06090F"
                isLoading={isSubmitting}
                onConfirm={() => setPinModalVisible(true)}
              />

              <TouchableOpacity
                onPress={handleCancelPress}
                className="mt-1 items-center rounded-2xl border border-amber-500/30 bg-amber-500/10 py-3"
                activeOpacity={0.8}
              >
                <Text className="text-xs font-extrabold text-amber-400">
                  {cancelRequestSent
                    ? "Cancellation Requested • Awaiting Customer Approval"
                    : "Request Customer Cancellation"}
                </Text>
              </TouchableOpacity>
            </>
          )}
        </ScrollView>
      </Animated.View>

      {/* PIN VERIFICATION MODAL */}
      <Modal
        visible={pinModalVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setPinModalVisible(false)}
      >
        <View
          className="flex-1 items-center justify-center bg-black/80 px-6"
          style={{ paddingBottom: effectiveKeyboardOffset }}
        >
          <View className="w-full rounded-3xl border border-slate-800 bg-[#090D16] p-6">
            <Text className="text-base font-black text-white">
              Verify Drop-off PIN
            </Text>
            <Text className="mt-1 text-xs text-slate-400">
              Ask {receiverName} for their 4-digit delivery code to complete
              Order #{displayOrderId} ({formatNaira(customerTotalFare)}).
            </Text>

            <TextInput
              value={enteredPin}
              onChangeText={(t) => setEnteredPin(t.replace(/[^0-9]/g, ""))}
              keyboardType="number-pad"
              maxLength={4}
              placeholder="0000"
              placeholderTextColor="#475569"
              className="my-5 rounded-2xl border border-slate-700 bg-[#111B2A] py-4 text-center text-2xl font-black tracking-[10px] text-white"
            />

            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={() => {
                  setPinModalVisible(false);
                  setEnteredPin("");
                }}
                className="flex-1 items-center rounded-2xl border border-slate-800 bg-[#111B2A] py-3.5"
              >
                <Text className="text-xs font-bold text-slate-300">Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleVerifyPin}
                disabled={isSubmitting}
                className="flex-[2] items-center rounded-2xl bg-emerald-500 py-3.5"
              >
                <Text className="text-xs font-black uppercase text-slate-950">
                  {isSubmitting ? "Verifying..." : "Confirm Delivery"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* CANCELLATION / POST-PICKUP CUSTOMER APPROVAL MODAL */}
      <Modal
        visible={cancelModalVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setCancelModalVisible(false)}
      >
        <View
          className="flex-1 justify-end bg-black/75"
          style={{ paddingBottom: effectiveKeyboardOffset }}
        >
          <View className="max-h-[85%] rounded-t-[32px] border-t border-slate-800 bg-[#090D16] p-5 pb-8">
            <Text className="text-base font-black text-white">
              {deliveryStage === "to_dropoff"
                ? "Request Customer Cancellation"
                : "Cancel Delivery Run"}
            </Text>
            <Text className="mt-1 text-xs text-slate-400">
              {deliveryStage === "to_dropoff"
                ? "Item has already been collected. Selecting a reason sends a cancellation request that the customer must accept."
                : "Choose a reason for cancelling before pickup:"}
            </Text>

            <View className="my-4 gap-2">
              {CANCEL_REASONS.map((reason) => {
                const active = selectedCancelReason === reason;
                return (
                  <TouchableOpacity
                    key={reason}
                    onPress={() => setSelectedCancelReason(reason)}
                    className={`rounded-2xl border px-4 py-3 ${
                      active
                        ? "border-[#E11D48] bg-[#E11D48]/15"
                        : "border-slate-800 bg-[#111B2A]"
                    }`}
                  >
                    <Text
                      className={`text-xs font-bold ${
                        active ? "text-white" : "text-slate-300"
                      }`}
                    >
                      {reason}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={() => setCancelModalVisible(false)}
                className="flex-1 items-center rounded-2xl border border-slate-800 bg-[#111B2A] py-3.5"
              >
                <Text className="text-xs font-bold text-slate-300">
                  Keep Run
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => submitOrderCancellation(selectedCancelReason)}
                disabled={isCancelling}
                className="flex-[2] items-center rounded-2xl bg-[#E11D48] py-3.5"
              >
                <Text className="text-xs font-black uppercase text-white">
                  {isCancelling
                    ? "Sending..."
                    : deliveryStage === "to_dropoff"
                    ? "Send Request to Customer"
                    : "Confirm Cancellation"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* CHAT MODAL — MATCHES DELIVERY TRACKING SO TEXT INPUT STAYS VISIBLE ABOVE KEYBOARD */}
      <Modal
        visible={chatModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => {
          Keyboard.dismiss();
          setChatModalVisible(false);
        }}
      >
        <View
          className="flex-1 justify-end bg-[#030712CC]"
          style={{
            paddingBottom: Platform.OS === "android" ? keyboardHeight : 0,
          }}
        >
          <TouchableOpacity
            className="flex-1"
            activeOpacity={1}
            onPress={() => {
              Keyboard.dismiss();
              setChatModalVisible(false);
            }}
          />

          <View
            className="overflow-hidden rounded-t-[28px] border-t border-slate-800 bg-[#090D16]"
            style={{
              height: keyboardHeight > 0 ? 300 : "72%",
            }}
          >
            {/* Chat Header */}
            <View className="flex-row items-center border-b border-slate-800 bg-[#0B111E] px-4 py-3">
              <View className="mr-3 h-9 w-9 items-center justify-center overflow-hidden rounded-full border border-slate-700 bg-slate-800">
                {customerAvatarUri && !avatarLoadFailed ? (
                  <Image
                    source={{ uri: customerAvatarUri }}
                    className="h-full w-full"
                    resizeMode="cover"
                    onError={() => setAvatarLoadFailed(true)}
                  />
                ) : (
                  <Ionicons name="person" size={18} color="#E11D48" />
                )}
              </View>

              <View className="flex-1">
                <Text className="text-sm font-bold text-white">
                  {customerName}
                </Text>
                <Text className="text-[10px] text-slate-400">
                  Order #{displayOrderId} • {vehicleType}
                </Text>
              </View>

              <TouchableOpacity
                onPress={() => handleCallPhone(customerPhone, "Customer")}
                className="mr-1 p-2"
              >
                <Ionicons name="call" size={19} color="#10B981" />
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  Keyboard.dismiss();
                  setChatModalVisible(false);
                }}
                className="p-2"
              >
                <Ionicons name="close" size={21} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            {/* Messages */}
            <ScrollView
              ref={chatScrollRef}
              className="flex-1 px-4 py-2"
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{
                flexGrow: 1,
                justifyContent: messages.length === 0 ? "center" : "flex-end",
              }}
              onContentSizeChange={() =>
                chatScrollRef.current?.scrollToEnd({ animated: true })
              }
            >
              {messages.length === 0 ? (
                <View className="items-center px-6">
                  <Ionicons
                    name="chatbubbles-outline"
                    size={28}
                    color="#475569"
                  />
                  <Text className="mt-1.5 text-center text-xs text-slate-400">
                    Send pickup updates or gate directions directly to{" "}
                    {customerName}.
                  </Text>
                </View>
              ) : (
                messages.map((msg) => {
                  const isMine = msg.sender === "rider";
                  return (
                    <View
                      key={msg.id}
                      className={`mb-2 max-w-[80%] rounded-2xl px-4 py-2 ${
                        isMine
                          ? "self-end bg-[#E11D48]"
                          : "self-start bg-slate-800"
                      }`}
                    >
                      <Text className="text-xs leading-4 text-white">
                        {msg.text}
                      </Text>
                      <View className="mt-1 flex-row items-center justify-end">
                        {!!msg.time && (
                          <Text className="text-[9px] text-slate-200/85">
                            {msg.time}
                          </Text>
                        )}
                        {isMine && <MessageTicks isRead={Boolean(msg.isRead)} />}
                      </View>
                    </View>
                  );
                })
              )}
            </ScrollView>

            {/* Quick Replies */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              className="max-h-10 border-t border-slate-800/70 bg-[#0B111E] px-3 py-1.5"
              contentContainerStyle={{ gap: 8 }}
            >
              {QUICK_CHAT_REPLIES.map((chip) => (
                <TouchableOpacity
                  key={chip}
                  onPress={() => handleSendMessage(chip)}
                  disabled={sendingMsg}
                  className="justify-center rounded-full border border-slate-700 bg-slate-800/90 px-3 py-1"
                >
                  <Text className="text-[11px] font-semibold text-slate-200">
                    {chip}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            {/* IMPROVED CHAT INPUT */}
            <View
              className="flex-row items-end border-t border-slate-800 bg-[#0F172A] px-3 py-3"
              style={{
                paddingBottom: Math.max(
                  12,
                  Platform.OS === "android" ? insets.bottom : 8
                ),
              }}
            >
              {/* Message Input */}
              <View className="mr-2 flex-1 flex-row items-end rounded-2xl border border-slate-700 bg-[#111B2A] px-3">
                <TextInput
                  value={inputText}
                  onChangeText={(text) => {
                    setInputText(text.slice(0, 500));
                  }}
                  onContentSizeChange={(event) => {
                    const height = event.nativeEvent.contentSize.height;
                    setInputHeight(Math.max(42, Math.min(height, 110)));
                  }}
                  onFocus={() => {
                    setTimeout(() => {
                      chatScrollRef.current?.scrollToEnd({ animated: true });
                    }, 200);
                  }}
                  placeholder="Message customer..."
                  placeholderTextColor="#64748B"
                  multiline
                  maxLength={500}
                  textAlignVertical="top"
                  scrollEnabled={inputHeight >= 110}
                  className="flex-1 py-3 text-[13px] leading-5 text-white"
                  style={{
                    height: inputHeight,
                    maxHeight: 110,
                    minHeight: 42,
                  }}
                  editable={!sendingMsg}
                />

                {/* Character Counter */}
                {inputText.length > 400 && (
                  <Text className="mb-3 ml-1 text-[9px] text-slate-500">
                    {inputText.length}/500
                  </Text>
                )}
              </View>

              {/* Send Button */}
              <TouchableOpacity
                onPress={() => handleSendMessage()}
                disabled={!inputText.trim() || sendingMsg}
                activeOpacity={0.8}
                className={`h-11 w-11 items-center justify-center rounded-2xl ${
                  inputText.trim() && !sendingMsg
                    ? "bg-[#E11D48]"
                    : "bg-slate-800"
                }`}
              >
                {sendingMsg ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Ionicons name="send" size={18} color="#FFFFFF" />
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
