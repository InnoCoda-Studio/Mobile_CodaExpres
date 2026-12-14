import React, { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
  Alert,
  Image,
  Modal,
  Platform,
  ScrollView,
  Share,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  Keyboard,
  Clipboard,
  Linking,
   ActivityIndicator,
} from "react-native";
import Mapbox from "@rnmapbox/maps";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation, useRoute } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RouteProp } from "@react-navigation/native";
import type { CustomerStackParamList } from "./Navigation/CustomerTabs";
import type { RideOption } from "./RideOptionsScreen";
import type { Place } from "./RouteSearchScreen";
import api from "../api/client";
import { formatInternationalPrice } from "../utils/currency";

const token = process.env.EXPO_PUBLIC_MAPBOX_TOKEN;
if (token) Mapbox.setAccessToken(token);

const VEHICLE_IMAGES = {
  BICYCLE: require("../../assets/bisycle_move.png"),
  MOTORCYCLE: require("../../assets/bike-man-on-rider.png"),
  CAR: require("../../assets/car.png"),
};

export type DeliveryRoute = { pickup: Place; dropoff: Place };
export type DeliveryStatus =
  | "searching"
  | "assigned"
  | "arriving"
  | "picked_up"
  | "in_transit"
  | "arrived_dropoff"
  | "delivered"
  | "cancelled";
export type RiderPosition = [number, number];
export type ChatMessage = {
  id: string;
  sender: "customer" | "rider";
  text: string;
  time: string;
  isRead?: boolean;
};
export type DeliveryTrackingData = {
  orderId: string;
  status: DeliveryStatus;
  riderName?: string;
  riderPhone?: string;
  riderRating?: string;
  riderTrips?: number;
  riderAvatar?: string | any;
  vehicleType?: string;
  vehicleModel?: string;
  vehiclePhoto?: string | any;
  plateNumber?: string;
  deliveryPin?: string;
  etaMins?: number;
  distanceKm?: number;
  riderCoordinates?: RiderPosition;
  fareAmount?: number;
  bankName?: string;
  accountNumber?: string;
  accountName?: string;
  updatedAt?: string;
};

type Props = {
  route?: DeliveryRoute;
  vehicle?: RideOption;
  tracking?: DeliveryTrackingData;
  onBack?: () => void;
  onRefresh?: () => void;
  chatMessages?: ChatMessage[];
  onSendMessage?: (text: string, orderId: string) => Promise<void>;
};

const validCoords = (v: unknown): v is RiderPosition =>
  Array.isArray(v) &&
  v.length === 2 &&
  v.every((n) => typeof n === "number" && Number.isFinite(n)) &&
  Math.abs(v[0]) <= 180 &&
  Math.abs(v[1]) <= 90;

const mapBackendStatus = (rawStatus?: string): DeliveryStatus => {
  const s = (rawStatus || "").toUpperCase();
  if (s === "SEARCHING" || s === "PENDING") return "searching";
  if (s === "ACCEPTED" || s === "ASSIGNED") return "assigned";
  if (s === "ARRIVED" || s === "ARRIVING" || s === "ARRIVED_PICKUP")
    return "arriving";
  if (s === "PICKED_UP") return "picked_up";
  if (s === "IN_TRANSIT") return "in_transit";
  if (s === "ARRIVED_DROPOFF") return "arrived_dropoff";
  if (s === "DELIVERED" || s === "COMPLETED") return "delivered";
  if (s === "CANCELLED") return "cancelled";
  return "assigned";
};

const normalizeVehicleCategory = (
  rawType?: string
): "BICYCLE" | "MOTORCYCLE" | "CAR" => {
  const t = (rawType || "").toUpperCase();
  if (t.includes("BICYCLE") || t.includes("PEDAL")) return "BICYCLE";
  if (t.includes("CAR") || t.includes("SEDAN") || t.includes("VAN"))
    return "CAR";
  return "MOTORCYCLE";
};

const calcDistanceKm = (a: RiderPosition, b: RiderPosition): number => {
  const R = 6371;
  const dLat = ((b[1] - a[1]) * Math.PI) / 180;
  const dLon = ((b[0] - a[0]) * Math.PI) / 180;
  const lat1 = (a[1] * Math.PI) / 180;
  const lat2 = (b[1] * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

const QUICK_REPLIES = [
  "I'm outside at the gate",
  "Please call when you arrive",
  "Receiver is waiting at dropoff",
  "Handle parcel with care",
];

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

export default function DeliveryTrackingScreen({
  route: propRoute,
  vehicle,
  tracking: propTracking,
  onBack,
  onRefresh,
  chatMessages,
  onSendMessage,
}: Props) {
  const insets = useSafeAreaInsets();
  const navigation =
    useNavigation<NativeStackNavigationProp<CustomerStackParamList>>();
  const navRoute = useRoute<RouteProp<CustomerStackParamList, "DeliveryTracking">>();
  const [draftHeight, setDraftHeight] = useState(44);
  const cameraRef = useRef<Mapbox.Camera>(null);
  const chatScrollRef = useRef<ScrollView>(null);
  const currentUserIdRef = useRef<number | null>(null);

  const [chatOpen, setChatOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [localMessages, setLocalMessages] = useState<ChatMessage[]>([]);
  const [copied, setCopied] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [isMinimized, setIsMinimized] = useState(false);
  const [routeLineCoords, setRouteLineCoords] = useState<RiderPosition[]>([]);
  const [followRider, setFollowRider] = useState(true);
  const sendingMessageRef = useRef(false);

  const params = (navRoute.params || {}) as Record<string, any>;
  const paramOrderId = params.orderId;
  const paramDropoffPin = params.dropoffPin;
  const paramPickupCoords: RiderPosition | undefined = validCoords(
    params.pickupCoords
  )
    ? params.pickupCoords
    : undefined;
  const paramDropoffCoords: RiderPosition | undefined = validCoords(
    params.dropoffCoords
  )
    ? params.dropoffCoords
    : undefined;

  const [liveTracking, setLiveTracking] = useState<DeliveryTrackingData | null>(
    null
  );
  const [liveRoute, setLiveRoute] = useState<DeliveryRoute | null>(null);

  const orderId = propTracking?.orderId || paramOrderId || "1";

  const fetchLiveOrderStatus = useCallback(async () => {
    if (propTracking) return;
    try {
      const response = await api.get(`/orders/${orderId}/status/`);
      const data = response.data;
      const orderObj = data.order || data;
      const riderObj = data.rider || orderObj.rider || {};

      if (orderObj.customer && typeof orderObj.customer === "number") {
        currentUserIdRef.current = orderObj.customer;
      }

      const parsedFare = Number(
        orderObj.dynamic_earnings ??
          orderObj.base_earnings ??
          orderObj.total_fare ??
          orderObj.fare ??
          0
      );

      const rLat = Number(riderObj.latitude ?? riderObj.lat);
      const rLng = Number(riderObj.longitude ?? riderObj.lng);
      const riderCoords: RiderPosition | undefined =
        Number.isFinite(rLat) && Number.isFinite(rLng) && rLat !== 0
          ? [rLng, rLat]
          : undefined;

      const pLat = Number(orderObj.pickup_latitude ?? orderObj.pickup_lat);
      const pLng = Number(orderObj.pickup_longitude ?? orderObj.pickup_lng);
      const dLat = Number(orderObj.dropoff_latitude ?? orderObj.dropoff_lat);
      const dLng = Number(orderObj.dropoff_longitude ?? orderObj.dropoff_lng);

      const resolvedPickup: RiderPosition =
        Number.isFinite(pLat) && Number.isFinite(pLng) && pLat !== 0
          ? [pLng, pLat]
          : paramPickupCoords || [3.3792, 6.5244];
      const resolvedDropoff: RiderPosition =
        Number.isFinite(dLat) && Number.isFinite(dLng) && dLat !== 0
          ? [dLng, dLat]
          : paramDropoffCoords || [3.385, 6.528];

      const mappedStatus = mapBackendStatus(data.status || orderObj.status);

      let computedEta = Number(riderObj.eta_mins || 0);
      if (riderCoords) {
        const target = ["picked_up", "in_transit", "arrived_dropoff"].includes(
          mappedStatus
        )
          ? resolvedDropoff
          : resolvedPickup;
        const kmLeft = calcDistanceKm(riderCoords, target);
        const speedKmh =
          normalizeVehicleCategory(
            riderObj.vehicle_type || orderObj.required_vehicle
          ) === "BICYCLE"
            ? 14
            : 28;
        computedEta = Math.max(1, Math.round((kmLeft / speedKmh) * 60));
      } else if (!computedEta) {
        computedEta = 4;
      }

      setLiveTracking({
        orderId: String(orderObj.id || orderId),
        status: mappedStatus,
        riderName: riderObj.full_name || riderObj.name || "Assigned Rider",
        riderPhone: riderObj.phone_number || riderObj.phone || "",
        riderRating: String(riderObj.rating || "4.9"),
        riderTrips: Number(riderObj.total_trips || 0),
        riderAvatar: riderObj.avatar || null,
        vehicleType:
          riderObj.vehicle_type || orderObj.required_vehicle || "MOTORCYCLE",
        vehicleModel: riderObj.vehicle_model || "",
        vehiclePhoto: riderObj.vehicle_photo || null,
        plateNumber: riderObj.plate_number || "",
        deliveryPin: String(
          orderObj.dropoff_pin ||
            orderObj.verification_pin ||
            paramDropoffPin ||
            ""
        ),
        etaMins: computedEta,
        distanceKm: Number(orderObj.distance_km || 0),
        riderCoordinates: riderCoords,
        fareAmount: parsedFare,
        bankName: riderObj.bank_name || "",
        accountNumber: riderObj.account_number || "",
        accountName:
          riderObj.account_name || riderObj.full_name || "CodaExpress Rider",
      });

      setLiveRoute({
        pickup: {
          id: "pickup",
          name: orderObj.pickup_address || "Pickup Location",
          address: orderObj.pickup_address || "Pickup Location",
          coordinates: resolvedPickup,
        },
        dropoff: {
          id: "dropoff",
          name: orderObj.dropoff_address || "Dropoff Location",
          address: orderObj.dropoff_address || "Dropoff Location",
          coordinates: resolvedDropoff,
        },
      });
    } catch (err) {
      console.log("Delivery tracking poll note:", err);
    }
  }, [
    orderId,
    paramDropoffPin,
    paramPickupCoords,
    paramDropoffCoords,
    propTracking,
  ]);

  const fetchChatMessages = useCallback(async () => {
    if (chatMessages) return;
    try {
      const res = await api.get(`/orders/${orderId}/messages/`);
      const list = Array.isArray(res.data) ? res.data : res.data?.results || [];
      const mapped: ChatMessage[] = list.map((m: any) => {
        const isCustomer =
          m.sender_role === "CUSTOMER" ||
          (currentUserIdRef.current !== null &&
            Number(m.sender) === currentUserIdRef.current);
        return {
          id: String(m.id),
          sender: isCustomer ? "customer" : "rider",
          text: m.message_text || m.message || m.text || m.content || "",
          time: m.created_at
            ? new Date(m.created_at).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })
            : "",
          isRead: Boolean(m.is_read ?? m.read ?? m.seen),
        };
      });
      setLocalMessages(mapped);
    } catch (err) {
      console.log("Fetch chat messages note:", err);
    }
  }, [orderId, chatMessages]);

  useEffect(() => {
    if (propTracking) return;
    fetchLiveOrderStatus();
    const interval = setInterval(fetchLiveOrderStatus, 3000);
    return () => clearInterval(interval);
  }, [fetchLiveOrderStatus, propTracking]);

  useEffect(() => {
    if (!chatOpen || chatMessages) return;
    fetchChatMessages();
    const chatInterval = setInterval(fetchChatMessages, 3000);
    return () => clearInterval(chatInterval);
  }, [chatOpen, chatMessages, fetchChatMessages]);

  const tracking: DeliveryTrackingData = propTracking ||
    liveTracking || {
      orderId,
      status: "assigned",
      riderName: "Assigned Rider",
      riderPhone: "",
      riderRating: "5.0",
      riderTrips: 0,
      vehicleType: vehicle?.id || "MOTORCYCLE",
      deliveryPin: paramDropoffPin || "",
      etaMins: 4,
      distanceKm: 0,
      fareAmount: 0,
    };

  const route = propRoute ||
    liveRoute || {
      pickup: {
        id: "p1",
        name: "Pickup Location",
        address: "Pickup Location",
        coordinates: paramPickupCoords || [3.3792, 6.5244],
      },
      dropoff: {
        id: "d1",
        name: "Dropoff Location",
        address: "Dropoff Location",
        coordinates: paramDropoffCoords || [3.385, 6.528],
      },
    };

  const pickup = route?.pickup?.coordinates;
  const dropoff = route?.dropoff?.coordinates;
  const hasPickup = validCoords(pickup);
  const hasDropoff = validCoords(dropoff);
  const hasRider = validCoords(tracking.riderCoordinates);
  

  const vehicleCategory = normalizeVehicleCategory(
    tracking.vehicleType || vehicle?.id
  );
  const isBicycle = vehicleCategory === "BICYCLE";
  const vehicleAsset = VEHICLE_IMAGES[vehicleCategory];

  const isPickedUpOrBeyond = [
    "picked_up",
    "in_transit",
    "arrived_dropoff",
    "delivered",
  ].includes(tracking.status);
  const canCancel = !isPickedUpOrBeyond && tracking.status !== "cancelled";

  const assigned =
    !["searching", "cancelled"].includes(tracking.status) &&
    !!tracking.riderName;
  const messages = chatMessages ?? localMessages;
  const canChat = assigned && tracking.status !== "delivered";

  const accountNumber = tracking.accountNumber || "";
  const bankName = tracking.bankName || "";
  const accountName = tracking.accountName || tracking.riderName || "Rider";
  const formattedFare =
    tracking.fareAmount && tracking.fareAmount > 0
      ? formatInternationalPrice(tracking.fareAmount)
      : params.price || vehicle?.price || "";

  useEffect(() => {
    if (!token || !hasPickup || !hasDropoff) return;
    const origin = hasRider ? tracking.riderCoordinates! : pickup;
    const destination = isPickedUpOrBeyond ? dropoff : pickup;

    const startPt =
      calcDistanceKm(origin, destination) < 0.05 ? pickup : origin;
    const endPt =
      calcDistanceKm(origin, destination) < 0.05 ? dropoff : destination;

    const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${startPt[0]},${startPt[1]};${endPt[0]},${endPt[1]}?geometries=geojson&overview=full&access_token=${encodeURIComponent(
      token
    )}`;

    fetch(url)
      .then((r) => r.json())
      .then((d) => {
        const coords = d?.routes?.[0]?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length > 1) {
          setRouteLineCoords(coords);
        } else {
          setRouteLineCoords([startPt, endPt]);
        }
      })
      .catch(() => setRouteLineCoords([startPt, endPt]));
  }, [
    hasPickup,
    hasDropoff,
    hasRider,
    tracking.riderCoordinates?.[0],
    tracking.riderCoordinates?.[1],
    isPickedUpOrBeyond,
  ]);

  useEffect(() => {
    if (followRider && hasRider && cameraRef.current) {
      cameraRef.current.setCamera({
        centerCoordinate: tracking.riderCoordinates!,
        zoomLevel: 15,
        animationDuration: 900,
      });
    }
  }, [
    followRider,
    hasRider,
    tracking.riderCoordinates?.[0],
    tracking.riderCoordinates?.[1],
  ]);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      (e) => setKeyboardHeight(e.endCoordinates.height)
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
      () => setKeyboardHeight(0)
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const center = useMemo<RiderPosition>(() => {
    if (hasRider) return tracking.riderCoordinates!;
    if (hasPickup && hasDropoff)
      return [(pickup[0] + dropoff[0]) / 2, (pickup[1] + dropoff[1]) / 2];
    if (hasPickup) return pickup;
    if (hasDropoff) return dropoff;
    return [3.3792, 6.5244];
  }, [
    hasRider,
    hasPickup,
    hasDropoff,
    tracking.riderCoordinates,
    pickup,
    dropoff,
  ]);

  const handleCopyAccount = () => {
    if (!accountNumber) return;
    Clipboard.setString(accountNumber);
    setCopied(true);
    Alert.alert("Copied!", "Account number copied to clipboard.");
    setTimeout(() => setCopied(false), 3000);
  };

  const handleSharePinWithReceiver = async () => {
    const vehicleDesc = isBicycle
      ? "Bicycle Dispatch"
      : `${tracking.vehicleModel || vehicleCategory}${
          tracking.plateNumber ? ` (${tracking.plateNumber})` : ""
        }`;
    const msg =
      `CodaExpress Delivery Update (Order #${tracking.orderId})\n` +
      `Rider: ${tracking.riderName || "Assigned Rider"}\n` +
      `Vehicle: ${vehicleDesc}\n` +
      (tracking.riderPhone ? `Phone: ${tracking.riderPhone}\n` : "") +
      (tracking.deliveryPin
        ? `Dropoff Verification PIN: ${tracking.deliveryPin}\n(Give this PIN to the rider only when you receive your parcel)`
        : "");

    try {
      await Share.share({ message: msg });
    } catch {
      Clipboard.setString(msg);
      Alert.alert("Copied", "Delivery & PIN details copied to clipboard.");
    }
  };

  const handleCallRider = () => {
    const phoneNumber = tracking.riderPhone;
    if (!phoneNumber) {
      Alert.alert("Unavailable", "Rider phone number is not available yet.");
      return;
    }
    Linking.openURL(`tel:${phoneNumber}`).catch(() => {
      Alert.alert("Call Failed", "Unable to open dialer on this device.");
    });
  };

  const handleBackPress = () => {
    if (onBack) {
      onBack();
      return;
    }
    Alert.alert(
      "Delivery Active",
      "What would you like to do?",
      [
        {
          text: "Go to Home",
          onPress: () => navigation.navigate("MainTabs"),
        },
        {
          text: "Book Another Rider",
          onPress: () => navigation.navigate("PackageDelivery"),
        },
        {
          text: "Stay on Track",
          style: "cancel",
        },
      ],
      { cancelable: true }
    );
  };

  const handleCancelOrder = async () => {
    if (!canCancel) {
      Alert.alert(
        "Cannot Cancel",
        "Your package has already been picked up and is in transit."
      );
      return;
    }
    try {
      await api.patch(`/orders/${tracking.orderId}/status/`, {
        status: "CANCELLED",
      });
    } catch (err: any) {
      Alert.alert(
        "Unable to Cancel",
        err?.response?.data?.error ||
          "This order can no longer be cancelled at its current stage."
      );
      return;
    }
    if (onBack) {
      onBack();
    } else {
      navigation.navigate("MainTabs");
    }
  };

const sendMessage = async (overrideText?: string) => {
  const text = (overrideText ?? draft).trim();

  if (
    !text ||
    sendingMessageRef.current ||
    !canChat
  ) {
    return;
  }

  sendingMessageRef.current = true;
  setSending(true);

  try {
    if (onSendMessage) {
      await onSendMessage(text, tracking.orderId);
    } else {
      await api.post(`/orders/${tracking.orderId}/messages/`, {
        message_text: text,
      });

      await fetchChatMessages();
    }

    if (!overrideText) {
      setDraft("");
      setDraftHeight(44);
    }

  } catch (error) {
    Alert.alert(
      "Message not sent",
      "We couldn't send your message. Please check your connection and try again."
    );
  } finally {
    sendingMessageRef.current = false;
    setSending(false);
  }
};

  const getStatusBannerText = () => {
    switch (tracking.status) {
      case "assigned":
        return "Rider accepted your order and is heading to pickup";
      case "arriving":
        return "Rider is arriving at pickup location shortly";
      case "picked_up":
      case "in_transit":
        return "Package picked up! Rider is en route to dropoff";
      case "arrived_dropoff":
        return "Rider is at dropoff! Share your 4-digit PIN to complete";
      case "delivered":
        return "Package delivered successfully!";
      case "cancelled":
        return "This delivery order was cancelled";
      default:
        return "Rider is on the way to your location";
    }
  };

  const currentStepIndex = (() => {
    if (tracking.status === "delivered") return 3;
    if (
      ["picked_up", "in_transit", "arrived_dropoff"].includes(tracking.status)
    )
      return 2;
    if (tracking.status === "arriving") return 1;
    return 0;
  })();

  const routeShape = useMemo(
    () =>
      routeLineCoords.length > 1
        ? {
            type: "Feature" as const,
            properties: {},
            geometry: {
              type: "LineString" as const,
              coordinates: routeLineCoords,
            },
          }
        : null,
    [routeLineCoords]
  );

  return (
    <View className="flex-1 bg-[#06090F]">
      {/* 1. LIVE MAPBOX MAP WITH REAL-TIME RIDER VEHICLE MARKER & POLYLINE */}
      <View className="absolute inset-0 bg-[#0B101D]">
        {token ? (
          <Mapbox.MapView
            style={{ flex: 1 }}
            styleURL={Mapbox.StyleURL.Dark}
            scaleBarEnabled={false}
            logoEnabled={false}
            attributionEnabled={false}
            onTouchStart={() => setFollowRider(false)}
          >
            <Mapbox.Camera
              ref={cameraRef}
              zoomLevel={14.8}
              centerCoordinate={center}
            />

            {routeShape && (
              <Mapbox.ShapeSource id="liveRouteSource" shape={routeShape}>
                <Mapbox.LineLayer
                  id="liveRouteLine"
                  style={{
                    lineColor: isPickedUpOrBeyond ? "#10B981" : "#38BDF8",
                    lineWidth: 4,
                    lineCap: "round",
                    lineJoin: "round",
                  }}
                />
              </Mapbox.ShapeSource>
            )}

            {hasPickup && (
              <Mapbox.MarkerView id="pickup-marker" coordinate={pickup}>
                <View className="w-8 h-8 rounded-full bg-[#10B981] border-2 border-white items-center justify-center shadow-lg">
                  <Ionicons name="radio-button-on" size={14} color="#FFF" />
                </View>
              </Mapbox.MarkerView>
            )}

            {hasDropoff && (
              <Mapbox.MarkerView id="dropoff-marker" coordinate={dropoff}>
                <View className="w-8 h-8 rounded-full bg-[#E11D48] border-2 border-white items-center justify-center shadow-lg">
                  <Ionicons name="location" size={16} color="#FFF" />
                </View>
              </Mapbox.MarkerView>
            )}

            {hasRider && (
              <Mapbox.MarkerView
                id="rider-live-marker"
                coordinate={tracking.riderCoordinates!}
                anchor={{ x: 0.5, y: 0.5 }}
              >
                <View className="items-center">
                  <View className="w-12 h-12 rounded-full bg-[#090D16] border-2 border-[#38BDF8] items-center justify-center shadow-2xl p-1.5">
                    <Image
                      source={vehicleAsset}
                      style={{ width: 32, height: 32 }}
                      resizeMode="contain"
                    />
                  </View>
                  <View className="bg-slate-950/95 border border-slate-700 px-2 py-0.5 rounded-full mt-1">
                    <Text className="text-white text-[9px] font-black">
                      {tracking.riderName?.split(" ")[0] || "Rider"} •{" "}
                      {tracking.etaMins || 4}m
                    </Text>
                  </View>
                </View>
              </Mapbox.MarkerView>
            )}
          </Mapbox.MapView>
        ) : (
          <View className="flex-1 items-center justify-center">
            <Text className="text-slate-500 text-xs">Mapbox Token Missing</Text>
          </View>
        )}
      </View>

      {/* 2. FLOATING TOP STATUS CARD + RECENTER BUTTON */}
      <View
        className="absolute left-4 right-4 z-10 flex-row items-center gap-2"
        style={{ top: insets.top + 10 }}
      >
        <View className="flex-1 bg-slate-950/90 border border-slate-800 px-3.5 py-2.5 rounded-2xl flex-row items-center justify-between shadow-2xl">
          <TouchableOpacity
            onPress={handleBackPress}
            className="w-9 h-9 rounded-full bg-slate-900 items-center justify-center border border-slate-800"
            activeOpacity={0.8}
          >
            <Ionicons name="arrow-back" size={18} color="#FFFFFF" />
          </TouchableOpacity>

          <View className="flex-1 mx-3">
            <Text className="text-white text-xs font-bold" numberOfLines={1}>
              {tracking.status === "delivered"
                ? "Delivery Completed"
                : tracking.status === "arrived_dropoff"
                ? "Rider at Dropoff"
                : isPickedUpOrBeyond
                ? `Dropoff in ~${tracking.etaMins || 4} min`
                : `Pickup in ~${tracking.etaMins || 4} min`}
            </Text>
            <Text className="text-slate-400 text-[10px]">
              Order #{tracking.orderId} •{" "}
              {hasRider ? "Live GPS Active" : "Connecting GPS..."}
            </Text>
          </View>

          <TouchableOpacity
            onPress={() => {
              setFollowRider(true);
              (onRefresh || fetchLiveOrderStatus)();
            }}
            className="w-9 h-9 rounded-full bg-slate-900 items-center justify-center border border-slate-800"
            activeOpacity={0.8}
          >
            <Ionicons
              name="locate"
              size={17}
              color={followRider ? "#38BDF8" : "#FFFFFF"}
            />
          </TouchableOpacity>
        </View>
      </View>

      {/* 3. BOTTOM TRACKING SHEET */}
      <ScrollView
        className={`absolute bottom-0 left-0 right-0 bg-[#090D16] rounded-t-[32px] border-t border-slate-800 px-5 pt-2 z-10 ${
          isMinimized ? "max-h-[108px]" : "max-h-[76%]"
        }`}
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom + 20, 30),
        }}
        showsVerticalScrollIndicator={false}
      >
        <TouchableOpacity
          onPress={() => setIsMinimized(!isMinimized)}
          className="items-center py-2 mb-1"
          activeOpacity={0.8}
        >
          <View className="w-12 h-1.5 rounded-full bg-slate-600 mb-1.5" />
          <View className="flex-row items-center gap-1">
            <Text className="text-[#94A3B8] text-[10px] font-bold uppercase">
              {isMinimized
                ? "Tap to expand rider & PIN details"
                : "Tap to minimize for full map"}
            </Text>
            <Ionicons
              name={isMinimized ? "chevron-up" : "chevron-down"}
              size={14}
              color="#94A3B8"
            />
          </View>
        </TouchableOpacity>

        {!isMinimized && (
          <>
            {/* 4-STEP VISUAL PROGRESS BAR */}
            <View className="bg-[#111B2A] border border-slate-800 rounded-2xl p-3.5 mb-3">
              <View className="flex-row items-center gap-2.5 mb-3">
                <View className="w-8 h-8 rounded-xl bg-[#E11D48]/15 items-center justify-center">
                  <Ionicons name="navigate" size={16} color="#E11D48" />
                </View>
                <Text className="text-white text-xs font-bold flex-1">
                  {getStatusBannerText()}
                </Text>
              </View>

              <View className="flex-row items-center justify-between gap-1.5">
                {["Accepted", "At Pickup", "In Transit", "Delivered"].map(
                  (label, idx) => {
                    const active = idx <= currentStepIndex;
                    return (
                      <View key={label} className="flex-1">
                        <View
                          className={`h-1.5 rounded-full mb-1 ${
                            active ? "bg-emerald-500" : "bg-slate-800"
                          }`}
                        />
                        <Text
                          className={`text-[9px] font-bold text-center ${
                            active ? "text-emerald-400" : "text-slate-500"
                          }`}
                        >
                          {label}
                        </Text>
                      </View>
                    );
                  }
                )}
              </View>
            </View>

            {/* RIDER IDENTITY + VEHICLE IMAGE & PLATE NUMBER CARD */}
            <View className="bg-[#111B2A] border border-slate-800 rounded-2xl p-4 mb-3">
              <View className="flex-row items-center justify-between">
                <View className="flex-row items-center flex-1 pr-2">
                  <View className="w-16 h-16 rounded-full bg-slate-800 border-2 border-[#E11D48] overflow-hidden items-center justify-center">
                    {tracking.riderAvatar ? (
                      <Image
                        source={
                          typeof tracking.riderAvatar === "string"
                            ? { uri: tracking.riderAvatar }
                            : tracking.riderAvatar
                        }
                        className="w-full h-full"
                        resizeMode="cover"
                      />
                    ) : (
                      <Ionicons name="person" size={30} color="#94A3B8" />
                    )}
                  </View>

                  <View className="ml-3 flex-1">
                    <Text
                      className="text-white text-base font-black"
                      numberOfLines={1}
                    >
                      {tracking.riderName || "Assigned Rider"}
                    </Text>
                    <View className="flex-row items-center mt-0.5">
                      <Ionicons name="star" size={12} color="#F59E0B" />
                      <Text className="text-amber-400 text-xs font-extrabold ml-1">
                        {tracking.riderRating || "5.0"}
                      </Text>
                      <Text className="text-slate-400 text-[11px] ml-1.5">
                        ({tracking.riderTrips || 0} trips)
                      </Text>
                    </View>
                    {!!tracking.vehicleModel && (
                      <Text
                        className="text-slate-300 text-[11px] font-semibold mt-0.5"
                        numberOfLines={1}
                      >
                        {tracking.vehicleModel}
                      </Text>
                    )}
                  </View>
                </View>

                <View className="items-center bg-slate-900/90 border border-slate-800 rounded-2xl px-3 py-2">
                  <Image
                    source={
                      tracking.vehiclePhoto
                        ? typeof tracking.vehiclePhoto === "string"
                          ? { uri: tracking.vehiclePhoto }
                          : tracking.vehiclePhoto
                        : vehicleAsset
                    }
                    style={{ width: 52, height: 38 }}
                    resizeMode="contain"
                  />
                  {isBicycle ? (
                    <View className="bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-md mt-1">
                      <Text className="text-emerald-400 text-[9px] font-extrabold uppercase">
                        Bicycle
                      </Text>
                    </View>
                  ) : (
                    <View className="bg-slate-800 border border-slate-600 px-2 py-0.5 rounded-md mt-1">
                      <Text className="text-white text-[10px] font-black tracking-wider uppercase">
                        {tracking.plateNumber || "PLATE N/A"}
                      </Text>
                    </View>
                  )}
                </View>
              </View>

              <View className="flex-row items-center justify-around pt-4 mt-4 border-t border-slate-800/80">
                <TouchableOpacity
                  onPress={handleCallRider}
                  className="items-center"
                >
                  <View className="w-11 h-11 rounded-full bg-emerald-500 items-center justify-center shadow-lg">
                    <Ionicons name="call" size={19} color="#FFFFFF" />
                  </View>
                  <Text className="text-slate-300 text-[10px] font-bold mt-1">
                    Call
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setChatOpen(true)}
                  className="items-center"
                >
                  <View className="w-11 h-11 rounded-full bg-sky-500 items-center justify-center shadow-lg relative">
                    <Ionicons
                      name="chatbubble-ellipses"
                      size={19}
                      color="#FFFFFF"
                    />
                    {messages.length > 0 && (
                      <View className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[#E11D48] border border-slate-900" />
                    )}
                  </View>
                  <Text className="text-slate-300 text-[10px] font-bold mt-1">
                    Chat
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handleSharePinWithReceiver}
                  className="items-center"
                >
                  <View className="w-11 h-11 rounded-full bg-indigo-500 items-center justify-center shadow-lg">
                    <Ionicons name="share-social" size={19} color="#FFFFFF" />
                  </View>
                  <Text className="text-slate-300 text-[10px] font-bold mt-1">
                    Share PIN
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() =>
                    Alert.alert(
                      "Emergency Safety",
                      "Dialing emergency services (112)...",
                      [
                        { text: "Cancel", style: "cancel" },
                        {
                          text: "Call 112",
                          style: "destructive",
                          onPress: () => Linking.openURL("tel:112"),
                        },
                      ]
                    )
                  }
                  className="items-center"
                >
                  <View className="w-11 h-11 rounded-full bg-rose-600 items-center justify-center shadow-lg">
                    <Ionicons
                      name="shield-checkmark"
                      size={19}
                      color="#FFFFFF"
                    />
                  </View>
                  <Text className="text-slate-300 text-[10px] font-bold mt-1">
                    Safety
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* 4-DIGIT DROPOFF VERIFICATION PIN CARD */}
            {!!tracking.deliveryPin && (
              <View className="bg-[#111B2A] border border-emerald-500/30 rounded-2xl p-3.5 mb-3 flex-row items-center justify-between">
                <View className="flex-1 pr-2">
                  <Text className="text-white text-xs font-extrabold">
                    Dropoff Verification PIN
                  </Text>
                  <Text className="text-slate-400 text-[10px] mt-0.5">
                    Share only when the parcel arrives safely at dropoff
                  </Text>
                </View>
                <View className="bg-emerald-500/15 border border-emerald-500/40 px-3.5 py-2 rounded-xl">
                  <Text className="text-emerald-400 text-base font-black tracking-widest">
                    {tracking.deliveryPin}
                  </Text>
                </View>
              </View>
            )}

            {/* DIRECT PAY TO DRIVER / BANK TRANSFER CARD */}
            <View className="bg-[#111B2A] border border-slate-800 rounded-2xl p-4 mb-3">
              <Text className="text-white text-sm font-extrabold mb-2.5">
                Pay directly to rider {formattedFare}
              </Text>

              {accountNumber ? (
                <>
                  <View className="flex-row items-center gap-3 mb-3">
                    <View className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 items-center justify-center">
                      <Ionicons name="card-outline" size={18} color="#10B981" />
                    </View>
                    <View className="flex-1">
                      <Text className="text-white text-sm font-black tracking-widest">
                        {accountNumber}
                      </Text>
                      <Text className="text-slate-400 text-[11px]">
                        {bankName ? `${bankName} • ` : ""}
                        {accountName}
                      </Text>
                    </View>
                  </View>

                  <TouchableOpacity
                    onPress={handleCopyAccount}
                    className="bg-emerald-500 rounded-xl py-3 items-center justify-center shadow-lg"
                    activeOpacity={0.85}
                  >
                    <Text className="text-slate-950 text-xs font-black">
                      {copied ? "Copied to Clipboard!" : "Copy transfer details"}
                    </Text>
                  </TouchableOpacity>
                </>
              ) : (
                <Text className="text-slate-400 text-xs">
                  Pay cash or ask {accountName} for transfer details upon
                  pickup/dropoff.
                </Text>
              )}
            </View>

            {/* ROUTE INFO */}
            <View className="bg-[#111B2A] border border-slate-800 rounded-2xl p-4 mb-3">
              <Text className="text-slate-400 text-[10px] font-bold uppercase mb-2.5">
                Delivery Route
              </Text>
              <View className="flex-row items-center mb-2.5">
                <View className="w-3 h-3 rounded-full bg-emerald-500 mr-3" />
                <Text
                  className="text-white text-xs font-bold flex-1"
                  numberOfLines={1}
                >
                  {route?.pickup?.name || "Pickup Location"}
                </Text>
              </View>
              <View className="flex-row items-center">
                <View className="w-3 h-3 rounded-full bg-[#E11D48] mr-3" />
                <Text
                  className="text-white text-xs font-bold flex-1"
                  numberOfLines={1}
                >
                  {route?.dropoff?.name || "Dropoff Location"}
                </Text>
              </View>
            </View>

            {/* CANCEL BUTTON (ONLY BEFORE PICKUP!) */}
            {canCancel ? (
              <TouchableOpacity
                onPress={() => {
                  Alert.alert(
                    "Cancel Delivery",
                    "Are you sure you want to cancel before pickup?",
                    [
                      { text: "No", style: "cancel" },
                      {
                        text: "Yes, Cancel",
                        style: "destructive",
                        onPress: handleCancelOrder,
                      },
                    ]
                  );
                }}
                className="bg-slate-900 border border-slate-800 rounded-2xl py-4 items-center justify-center mb-4"
                activeOpacity={0.8}
              >
                <Text className="text-rose-500 font-bold text-sm">
                  Cancel delivery (Before Pickup)
                </Text>
              </TouchableOpacity>
            ) : (
              isPickedUpOrBeyond &&
              tracking.status !== "delivered" && (
                <View className="bg-slate-900/70 border border-slate-800 rounded-2xl p-3.5 mb-4 flex-row items-center gap-2.5">
                  <Ionicons name="lock-closed" size={16} color="#10B981" />
                  <Text className="text-slate-400 text-[11px] flex-1">
                    Parcel is already with the rider. Cancellation is locked to
                    protect your delivery.
                  </Text>
                </View>
              )
            )}
          </>
        )}
      </ScrollView>

   

{/* FRIENDLY CUSTOMER-TO-RIDER CHAT */}
<Modal
  visible={chatOpen}
  animationType="slide"
  transparent
  statusBarTranslucent
  onRequestClose={() => {
    Keyboard.dismiss();
    setChatOpen(false);
  }}
>
  <View className="flex-1 justify-end bg-black/75">
    <TouchableOpacity
      className="flex-1"
      activeOpacity={1}
      onPress={() => {
        Keyboard.dismiss();
        setChatOpen(false);
      }}
    />

    <View
      className="overflow-hidden rounded-t-[30px] border-t border-slate-700 bg-[#090D16]"
      style={{
        height: keyboardHeight > 0 ? "88%" : "72%",
        marginBottom: keyboardHeight,
        paddingBottom: keyboardHeight - 170
      }}
    >
      {/* CHAT HEADER */}
      <View className="flex-row items-center border-b border-slate-800 bg-[#111B2A] px-4 py-4">
        <View className="mr-3 h-12 w-12 items-center justify-center overflow-hidden rounded-full border-2 border-emerald-500 bg-slate-800">
          {tracking.riderAvatar ? (
            <Image
              source={
                typeof tracking.riderAvatar === "string"
                  ? { uri: tracking.riderAvatar }
                  : tracking.riderAvatar
              }
              className="h-full w-full"
              resizeMode="cover"
            />
          ) : (
            <Ionicons name="person" size={22} color="#10B981" />
          )}
        </View>

        <View className="flex-1">
          <Text className="text-base font-black text-white">
            {tracking.riderName || "Your Rider"}
          </Text>

          <View className="mt-1 flex-row items-center">
            <View className="mr-1.5 h-2 w-2 rounded-full bg-emerald-400" />
            <Text className="text-[10px] font-medium text-slate-400">
              Your CodaExpress delivery chat
            </Text>
          </View>
        </View>

        <TouchableOpacity
          onPress={handleCallRider}
          className="mr-2 h-10 w-10 items-center justify-center rounded-full bg-emerald-500/10"
        >
          <Ionicons name="call-outline" size={19} color="#10B981" />
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => {
            Keyboard.dismiss();
            setChatOpen(false);
          }}
          className="h-9 w-9 items-center justify-center rounded-full bg-slate-800"
        >
          <Ionicons name="close" size={20} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      {/* ORDER CONTEXT */}
      <View className="flex-row items-center justify-between border-b border-slate-800/70 bg-[#0B111E] px-4 py-2.5">
        <View className="flex-row items-center">
          <Ionicons name="cube-outline" size={14} color="#38BDF8" />
          <Text className="ml-2 text-[10px] font-bold text-slate-300">
            Order #{tracking.orderId}
          </Text>
        </View>

        <Text className="text-[10px] font-semibold text-slate-400">
          {isBicycle
            ? "Bicycle delivery"
            : tracking.vehicleModel || vehicleCategory}
        </Text>
      </View>

      {/* CHAT MESSAGES */}
      <ScrollView
        ref={chatScrollRef}
        className="flex-1 px-4 py-4"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: messages.length === 0 ? "center" : "flex-end",
          paddingBottom: 12,
        }}
        onContentSizeChange={() =>
          chatScrollRef.current?.scrollToEnd({ animated: true })
        }
      >
        {messages.length === 0 ? (
          <View className="items-center px-5 py-8">
            <View className="mb-4 h-16 w-16 items-center justify-center rounded-full bg-emerald-500/10">
              <Ionicons
                name="chatbubbles"
                size={30}
                color="#10B981"
              />
            </View>

            <Text className="mb-2 text-center text-base font-black text-white">
              Say hello! 👋
            </Text>

            <Text className="max-w-[260px] text-center text-xs leading-5 text-slate-400">
              You're chatting directly with your delivery rider.
              Ask questions, share directions, give instructions or
              let them know where to find you.
            </Text>

            <View className="mt-5 flex-row items-center rounded-full border border-slate-700 bg-[#111B2A] px-3 py-2">
              <Ionicons
                name="shield-checkmark-outline"
                size={13}
                color="#10B981"
              />
              <Text className="ml-2 text-[9px] font-semibold text-slate-400">
                Keep your conversation delivery-related
              </Text>
            </View>
          </View>
        ) : (
          messages.map((msg) => {
            const isMine = msg.sender === "customer";

            return (
              <View
                key={msg.id}
                className={`mb-3 max-w-[85%] ${
                  isMine ? "self-end" : "self-start"
                }`}
              >
                <Text
                  className={`mb-1 text-[9px] font-bold text-slate-500 ${
                    isMine ? "text-right" : "text-left"
                  }`}
                >
                  {isMine ? "You" : tracking.riderName || "Your Rider"}
                </Text>

                <View
                  className={`rounded-2xl px-4 py-3 ${
                    isMine
                      ? "rounded-br-md bg-[#E11D48]"
                      : "rounded-bl-md border border-slate-700 bg-[#172235]"
                  }`}
                >
                  <Text className="text-xs leading-5 text-white">
                    {msg.text}
                  </Text>

                  <View className="mt-1.5 flex-row items-center justify-end">
                    {!!msg.time && (
                      <Text className="text-[9px] text-slate-200/70">
                        {msg.time}
                      </Text>
                    )}

                    {isMine && (
                      <MessageTicks isRead={Boolean(msg.isRead)} />
                    )}
                  </View>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* FRIENDLY QUICK REPLIES */}
      {canChat && (
        <View className="border-t border-slate-800/70 bg-[#0B111E] py-2">
          <Text className="mb-2 px-4 text-[9px] font-bold uppercase tracking-wider text-slate-500">
            Quick messages
          </Text>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingHorizontal: 12,
              gap: 8,
            }}
          >
            {[
              "Hello! 👋",
              "I'm at the gate",
              "Please call me",
              "How far are you?",
              "I'm waiting outside",
              "Thank you!",
            ].map((chip) => (
              <TouchableOpacity
                key={chip}
                onPress={() => sendMessage(chip)}
                disabled={sending}
                className="rounded-full border border-slate-700 bg-[#172235] px-3.5 py-2"
              >
                <Text className="text-[10px] font-semibold text-slate-200">
                  {chip}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      {/* MESSAGE COMPOSER */}
      <View
        className="flex-row items-end border-t border-slate-800 bg-[#111B2A] px-3 pt-3"
        style={{
          paddingBottom:
            keyboardHeight > 0 ? 12 : Math.max(insets.bottom, 14),
        }}
      >
        <View className="mr-2 flex-1">
          <TextInput
            value={draft}
            onChangeText={(value) => {
              setDraft(value);
              if (!value) setDraftHeight(44);
            }}
            onFocus={() => {
              setTimeout(() => {
                chatScrollRef.current?.scrollToEnd({
                  animated: true,
                });
              }, 200);
            }}
            onContentSizeChange={(event) => {
              setDraftHeight(
                Math.min(
                  110,
                  Math.max(
                    44,
                    event.nativeEvent.contentSize.height + 8
                  )
                )
              );
            }}
            placeholder={
              canChat
                ? "Write a message..."
                : "Chat is unavailable for this order"
            }
            placeholderTextColor="#64748B"
            multiline
            maxLength={1000}
            editable={canChat && !sending}
            scrollEnabled={draftHeight >= 110}
            textAlignVertical="top"
            style={{
              height: draftHeight,
              maxHeight: 110,
              minHeight: 44,
              color: "#FFFFFF",
              paddingTop: 12,
              paddingBottom: 10,
            }}
            className="rounded-2xl border border-slate-700 bg-[#090D16] px-4 text-xs"
          />

          {draft.length > 800 && (
            <Text className="mt-1 text-right text-[9px] text-slate-500">
              {draft.length}/1000
            </Text>
          )}
        </View>

        <TouchableOpacity
          onPress={() => sendMessage()}
          disabled={!draft.trim() || sending || !canChat}
          className={`mb-0.5 h-11 w-11 items-center justify-center rounded-2xl ${
            draft.trim() && !sending && canChat
              ? "bg-[#E11D48]"
              : "bg-slate-700"
          }`}
        >
          {sending ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Ionicons
              name="send"
              size={18}
              color="#FFFFFF"
            />
          )}
        </TouchableOpacity>
      </View>
    </View>
  </View>
</Modal>

    </View>
  );
}
