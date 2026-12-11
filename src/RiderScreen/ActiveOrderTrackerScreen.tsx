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
} from "react-native";
import Mapbox from "@rnmapbox/maps";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import axiosInstance from "../api/client";

const token = process.env.EXPO_PUBLIC_MAPBOX_TOKEN;
if (token) Mapbox.setAccessToken(token);

type Props = {
  order?: {
    id: string;
    pickup: string;
    dropoff: string;
    distance: string;
    estimatedEarnings: string;
    customerName: string;
    customerPhone: string;
    packageType: string;
    raw?: any;
  };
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
  "Personal / bike issue",
];

const QUICK_CHAT_REPLIES = [
  "I'm outside / at the gate",
  "Arrived at pickup",
  "On my way to drop-off",
  "Please share your 4-digit PIN",
];

const CANCEL_ENDPOINTS = (id: number) => [
  `orders/${id}/cancel/`,
  `orders/rider/${id}/cancel/`,
  `rider/orders/${id}/cancel/`,
];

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

function parseReadState(rawMsg: any): { isRead: boolean; readAt: string | null } {
  const readAtRaw =
    rawMsg?.read_at ??
    rawMsg?.seen_at ??
    rawMsg?.read_timestamp ??
    null;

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
    statusStr === "read" || statusStr === "seen" || statusStr === "delivered_read";

  const isRead =
    explicitBool !== null
      ? explicitBool
      : Boolean(readAtRaw) || statusSaysRead;

  return {
    isRead,
    readAt: readAtRaw ? String(readAtRaw) : null,
  };
}

/**
 * Drag-to-right slider button matching CodaExpress dark/crimson/emerald theme
 */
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
      {/* Dynamic progress fill behind thumb */}
      <Animated.View
        style={{
          width: fillWidth,
          backgroundColor: accentColor,
          opacity: 0.22,
        }}
        className="absolute bottom-0 left-0 top-0 rounded-2xl"
      />

      {/* Center prompt */}
      <View className="items-center px-14" pointerEvents="none">
        <Text className="text-xs font-black uppercase tracking-wider text-white">
          {isLoading ? "Updating..." : label}
        </Text>
        <Text className="mt-0.5 text-[10px] font-semibold text-slate-400">
          {subLabel} →→
        </Text>
      </View>

      {/* Draggable thumb */}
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
  order = {
    id: "CDX-94821",
    pickup: "Bola Matanmi St, Lekki Phase 1",
    dropoff: "Royal Garden Estate, Ajah",
    distance: "4.2 km",
    estimatedEarnings: "₦2,600",
    customerName: "Paul O.",
    customerPhone: "+2348031234567",
    packageType: "Documents & Laptop Box",
  },
  onBack = () => {},
}: Props) {
  const insets = useSafeAreaInsets();
  const chatScrollRef = useRef<ScrollView | null>(null);

  const [deliveryStage, setDeliveryStage] = useState<
    "to_pickup" | "to_dropoff" | "completed"
  >("to_pickup");
  const [showFareBreakdown, setShowFareBreakdown] = useState(false);
  const [pinModalVisible, setPinModalVisible] = useState(false);
  const [chatModalVisible, setChatModalVisible] = useState(false);
  const [enteredPin, setEnteredPin] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Dynamic cancellation state
  const [cancelModalVisible, setCancelModalVisible] = useState(false);
  const [selectedCancelReason, setSelectedCancelReason] = useState<string>(
    CANCEL_REASONS[0]
  );
  const [isCancelling, setIsCancelling] = useState(false);

  // Keyboard height for Android/iOS Modal safety
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  // Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState("");
  const [sendingMsg, setSendingMsg] = useState(false);

  const receiverName =
    order?.customerName ||
    order?.raw?.customer_name ||
    order?.raw?.pickup_contact_name ||
    "Customer";

  const resolvedOrderId = (() => {
    const rawId = Number(order.raw?.id);
    if (Number.isInteger(rawId) && rawId > 0) return rawId;
    const directId = Number(order.id);
    if (Number.isInteger(directId) && directId > 0) return directId;
    return null;
  })();

  const hasRealBackendOrder = resolvedOrderId !== null;

  // Transparent fare breakdown calculation from Django Order fields
  const raw = order.raw || {};
  const grossFare = parseNumeric(
    raw.final_earnings ??
      raw.dynamic_earnings ??
      raw.base_earnings ??
      order.estimatedEarnings,
    2600
  );
  const baseFare = parseNumeric(raw.base_earnings, grossFare);
  const waitingFee = parseNumeric(raw.waiting_fee ?? raw.demurrage_fee, 0);
  const surgeBonus = Math.max(0, grossFare - baseFare - waitingFee);
  const commissionRate = parseNumeric(raw.commission_rate, 0.12); // Default 12% platform fee
  const platformFee = Math.round(grossFare * commissionRate);
  const netRiderPayout = Math.max(0, grossFare - platformFee);
  const distKm = Math.max(0.1, parseNumeric(raw.distance_km ?? order.distance, 4.2));
  const ratePerKm = Math.round(netRiderPayout / distKm);

  useEffect(() => {
    const showEvent =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

    const showSub = Keyboard.addListener(showEvent, (e) => {
      setKeyboardHeight(e.endCoordinates?.height || 0);
      setTimeout(() => {
        chatScrollRef.current?.scrollToEnd({ animated: true });
      }, 100);
    });

    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  // Mark incoming customer/receiver messages as read when rider opens or views chat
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
      await axiosInstance.post(
        `orders/${resolvedOrderId}/messages/mark-read/`,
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
    if (!hasRealBackendOrder || !resolvedOrderId) return;
    try {
      const res = await axiosInstance.get(
        `orders/${resolvedOrderId}/messages/`,
        { timeout: 8000 }
      );
      const list = Array.isArray(res.data)
        ? res.data
        : Array.isArray(res.data?.results)
        ? res.data.results
        : Array.isArray(res.data?.messages)
        ? res.data.messages
        : [];

      const mapped: ChatMessage[] = list.map((m: any) => {
        const senderRole = String(
          m.sender_role ?? m.role ?? m.sender_type ?? ""
        )
          .trim()
          .toLowerCase();
        const isRider =
          senderRole === "rider" ||
          Boolean(m.is_rider) ||
          Boolean(m.is_me);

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
          senderLabel: isRider ? "Rider" : receiverName,
          text: String(m.message_text ?? m.text ?? m.message ?? ""),
          time: timeLabel || "Now",
          isRead,
          readAt,
        };
      });

      setMessages(mapped);

      const hasUnreadFromReceiver = mapped.some(
        (msg) => msg.sender === "customer" && !msg.isRead
      );
      if (chatModalVisible && hasUnreadFromReceiver) {
        await markMessagesAsRead();
      }
    } catch (err: any) {
      console.log(
        "Fetch order messages error:",
        err?.response?.status,
        err?.response?.data || err?.message
      );
    }
  }, [
    chatModalVisible,
    hasRealBackendOrder,
    markMessagesAsRead,
    receiverName,
    resolvedOrderId,
  ]);

  // Dynamic background + foreground chat polling so unread badges update live
  useEffect(() => {
    if (!hasRealBackendOrder) return;
    fetchMessages().then(() => {
      if (chatModalVisible) markMessagesAsRead();
    });
    const intervalMs = chatModalVisible ? 3000 : 7000;
    const timer = setInterval(fetchMessages, intervalMs);
    return () => clearInterval(timer);
  }, [chatModalVisible, fetchMessages, hasRealBackendOrder, markMessagesAsRead]);

  // 1. CALL CUSTOMER
  const handleCallCustomer = () => {
    if (!order.customerPhone) {
      Alert.alert("No Phone Number", "Customer phone number is unavailable.");
      return;
    }
    const phoneUrl = `tel:${order.customerPhone}`;
    Linking.openURL(phoneUrl).catch(() => {
      Alert.alert("Call Failed", "Unable to open device dialer.");
    });
  };

  // 2. OPEN EXTERNAL MAPS
  const handleOpenExternalMaps = () => {
    const destination =
      deliveryStage === "to_pickup" ? order.pickup : order.dropoff;
    const url =
      Platform.select({
        ios: `maps:0,0?q=${encodeURIComponent(destination)}`,
        android: `geo:0,0?q=${encodeURIComponent(destination)}`,
      }) ||
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        destination
      )}`;

    Linking.openURL(url).catch(() => {
      Alert.alert(
        "Maps App Not Found",
        "Please download Google Maps to view turn-by-turn directions.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Get Google Maps",
            onPress: () =>
              Linking.openURL(
                "https://play.google.com/store/apps/details?id=com.google.android.apps.maps"
              ),
          },
        ]
      );
    });
  };

  // 3. SEND CHAT MESSAGE (Synced to Django OrderMessage)
  const handleSendMessage = async (overrideText?: string) => {
    const trimmed = (overrideText ?? inputText).trim();
    if (!trimmed || sendingMsg) return;

    const tempId = `temp-${Date.now()}`;
    const optimisticMsg: ChatMessage = {
      id: tempId,
      sender: "rider",
      senderLabel: "Rider",
      text: trimmed,
      time: new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
      isRead: false,
      readAt: null,
    };

    setMessages((prev) => [...prev, optimisticMsg]);
    if (!overrideText) setInputText("");
    setTimeout(() => {
      chatScrollRef.current?.scrollToEnd({ animated: true });
    }, 80);

    if (!hasRealBackendOrder || !resolvedOrderId) return;

    setSendingMsg(true);
    try {
      await axiosInstance.post(
        `orders/${resolvedOrderId}/messages/`,
        { message_text: trimmed, sender_role: "rider" },
        { timeout: 8000 }
      );
      await fetchMessages();
    } catch (err: any) {
      console.log(
        "Send message error:",
        err?.response?.status,
        err?.response?.data || err?.message
      );
      Alert.alert(
        "Message Not Delivered",
        err?.response?.data?.detail ||
          err?.response?.data?.error ||
          "Could not send message right now."
      );
    } finally {
      setSendingMsg(false);
    }
  };

  // 4. CONFIRM PICKUP (Synced to Django)
  const handleConfirmPickup = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      if (hasRealBackendOrder && resolvedOrderId) {
        try {
          await axiosInstance.post(
            `orders/${resolvedOrderId}/pickup/`,
            {},
            { timeout: 10000 }
          );
        } catch (err: any) {
          if (err?.response?.status === 404 || err?.response?.status === 405) {
            await axiosInstance.patch(
              `orders/${resolvedOrderId}/status/`,
              { status: "IN_TRANSIT" },
              { timeout: 10000 }
            );
          } else {
            throw err;
          }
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

  // 5. DYNAMIC CANCEL ORDER
  const submitOrderCancellation = async (reason: string) => {
    if (isCancelling) return;
    setIsCancelling(true);

    try {
      if (hasRealBackendOrder && resolvedOrderId) {
        let succeeded = false;
        let lastError: any = null;

        for (const path of CANCEL_ENDPOINTS(resolvedOrderId)) {
          try {
            await axiosInstance.post(
              path,
              { reason, cancel_reason: reason },
              { timeout: 10000 }
            );
            succeeded = true;
            break;
          } catch (err: any) {
            lastError = err;
            const status = err?.response?.status;
            if (status === 404 || status === 405) {
              continue;
            }
            throw err;
          }
        }

        if (!succeeded && lastError) {
          throw lastError;
        }
      }

      setCancelModalVisible(false);
      onBack();
    } catch (err: any) {
      const status = err?.response?.status;
      const serverMsg =
        err?.response?.data?.error ||
        err?.response?.data?.detail ||
        err?.response?.data?.message ||
        (status === 400
          ? "This order can no longer be cancelled in its current status."
          : "Could not cancel order. Check your connection and try again.");

      Alert.alert("Cancellation Failed", String(serverMsg));
    } finally {
      setIsCancelling(false);
    }
  };

  const handleCancelOrder = () => {
    setCancelModalVisible(true);
  };

  // 6. VERIFY PIN & COMPLETE DELIVERY (Synced to Django)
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
        try {
          await axiosInstance.post(
            `orders/${resolvedOrderId}/complete/`,
            { dropoff_pin: enteredPin },
            { timeout: 10000 }
          );
        } catch (err: any) {
          if (err?.response?.status === 404 || err?.response?.status === 405) {
            await axiosInstance.patch(
              `orders/${resolvedOrderId}/status/`,
              { status: "COMPLETED", dropoff_pin: enteredPin },
              { timeout: 10000 }
            );
          } else {
            throw err;
          }
        }
      }

      Keyboard.dismiss();
      setPinModalVisible(false);
      setDeliveryStage("completed");

      Alert.alert(
        "Delivery Completed!",
        `Net payout of ${formatNaira(netRiderPayout)} credited for this run.`,
        [{ text: "Back to Dashboard", onPress: onBack }]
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

  const rawLat = Number(
    order.raw?.pickup_lat ?? order.raw?.pickup_latitude ?? 6.4698
  );
  const rawLng = Number(
    order.raw?.pickup_lng ?? order.raw?.pickup_longitude ?? 3.505
  );
  const centerCoord: [number, number] = [
    Number.isFinite(rawLng) && rawLng !== 0 ? rawLng : 3.505,
    Number.isFinite(rawLat) && rawLat !== 0 ? rawLat : 6.4698,
  ];

  const unreadFromReceiverCount = messages.filter(
    (m) => m.sender === "customer" && !m.isRead
  ).length;

  return (
    <View className="flex-1 bg-[#06090F]">
      {/* MAPBOX BACKGROUND */}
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
                centerCoordinate: centerCoord,
                zoomLevel: 14,
              }}
            />
            <Mapbox.PointAnnotation
              id="rider-marker"
              coordinate={centerCoord}
            >
              <View className="h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-[#E11D48] shadow-xl">
                <Ionicons name="bicycle" size={18} color="#FFFFFF" />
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
          onPress={onBack}
          className="h-9 w-9 items-center justify-center rounded-full border border-slate-800 bg-slate-900"
          activeOpacity={0.8}
        >
          <Ionicons name="arrow-back" size={18} color="#FFFFFF" />
        </TouchableOpacity>

        <View className="mx-3 flex-1 items-center">
          <Text className="text-xs font-black uppercase tracking-wider text-white">
            {deliveryStage === "to_pickup"
              ? "Heading to Pickup"
              : "Heading to Drop-off"}
          </Text>
          <Text className="text-[10px] text-slate-400">
            Order #{order.id} • {order.distance}
          </Text>
        </View>

        <TouchableOpacity
          onPress={handleCancelOrder}
          className="h-9 w-9 items-center justify-center rounded-full border border-rose-500/30 bg-rose-500/10"
          activeOpacity={0.8}
        >
          <Ionicons name="close" size={16} color="#FB7185" />
        </TouchableOpacity>
      </View>

      {/* BOTTOM ACTIVE ORDER SHEET */}
      <ScrollView
        className="absolute bottom-0 left-0 right-0 z-20 max-h-[68%] rounded-t-[32px] border-t border-slate-800 bg-[#090D16] px-5 pt-4"
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom + 20, 30),
        }}
        showsVerticalScrollIndicator={false}
      >
        <View className="mb-4 h-1.5 w-12 self-center rounded-full bg-slate-700" />

        {/* TRANSPARENT EARNINGS & FARE BREAKDOWN CARD */}
        <View className="mb-4 rounded-2xl border border-slate-800 bg-[#111B2A] p-4">
          <TouchableOpacity
            onPress={() => setShowFareBreakdown((prev) => !prev)}
            className="flex-row items-center justify-between"
            activeOpacity={0.8}
          >
            <View>
              <View className="flex-row items-center gap-1.5">
                <Text className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Net Rider Payout
                </Text>
                <View className="rounded bg-emerald-500/15 px-1.5 py-0.5">
                  <Text className="text-[9px] font-black text-emerald-400">
                    ₦{ratePerKm}/km
                  </Text>
                </View>
              </View>
              <Text className="mt-0.5 text-xl font-black text-emerald-400">
                {formatNaira(netRiderPayout)}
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
                {order.packageType}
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
            <View className="mt-3 border-t border-slate-800 pt-3 gap-1.5">
              <View className="flex-row justify-between">
                <Text className="text-xs text-slate-400">Customer Fare</Text>
                <Text className="text-xs font-bold text-white">
                  {formatNaira(baseFare)}
                </Text>
              </View>

              {surgeBonus > 0 && (
                <View className="flex-row justify-between">
                  <Text className="text-xs text-slate-400">
                    Surge / Traffic Adjustment
                  </Text>
                  <Text className="text-xs font-bold text-emerald-400">
                    +{formatNaira(surgeBonus)}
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

              <View className="flex-row justify-between">
                <Text className="text-xs text-slate-400">
                  Platform Service Fee ({Math.round(commissionRate * 100)}%)
                </Text>
                <Text className="text-xs font-bold text-rose-400">
                  -{formatNaira(platformFee)}
                </Text>
              </View>

              <View className="mt-1 flex-row justify-between border-t border-slate-800/80 pt-1.5">
                <Text className="text-xs font-extrabold text-white">
                  Your Take-Home
                </Text>
                <Text className="text-xs font-black text-emerald-400">
                  {formatNaira(netRiderPayout)}
                </Text>
              </View>
            </View>
          )}
        </View>

        {/* CUSTOMER CONTACT & ACTIONS */}
        <View className="mb-4 flex-row items-center justify-between rounded-2xl border border-slate-800 bg-[#111B2A] p-4">
          <View className="flex-row items-center gap-3">
            <View className="h-11 w-11 items-center justify-center rounded-full border border-slate-800 bg-slate-900">
              <Ionicons name="person" size={20} color="#E11D48" />
            </View>
            <View>
              <Text className="text-sm font-extrabold text-white">
                {receiverName}
              </Text>
              <Text className="text-[10px] text-slate-400">
                {order.customerPhone || "No phone provided"}
              </Text>
            </View>
          </View>

          <View className="flex-row gap-2">
            <TouchableOpacity
              onPress={handleCallCustomer}
              className="h-10 w-10 items-center justify-center rounded-xl bg-emerald-500 shadow-lg"
              activeOpacity={0.8}
            >
              <Ionicons name="call" size={18} color="#FFFFFF" />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setChatModalVisible(true)}
              className="relative h-10 w-10 items-center justify-center rounded-xl bg-sky-500 shadow-lg"
              activeOpacity={0.8}
            >
              <Ionicons name="chatbubble-ellipses" size={18} color="#FFFFFF" />
              {unreadFromReceiverCount > 0 ? (
                <View className="absolute -right-1 -top-1 h-4 min-w-[16px] items-center justify-center rounded-full bg-[#E11D48] px-1">
                  <Text className="text-[9px] font-black text-white">
                    {unreadFromReceiverCount}
                  </Text>
                </View>
              ) : null}
            </TouchableOpacity>
          </View>
        </View>

        {/* ROUTE STEPS & EXTERNAL MAPS BUTTON */}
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
              <Text className="text-xs font-bold text-white" numberOfLines={1}>
                {order.pickup}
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
              <Text className="text-xs font-bold text-white" numberOfLines={1}>
                {order.dropoff}
              </Text>
            </View>
          </View>

          <TouchableOpacity
            onPress={handleOpenExternalMaps}
            className="flex-row items-center justify-center gap-2 rounded-xl border border-slate-800 bg-[#090D16] py-3"
            activeOpacity={0.8}
          >
            <Ionicons name="navigate" size={16} color="#38BDF8" />
            <Text className="text-xs font-bold text-sky-400">
              Open Google Maps / Navigation App
            </Text>
          </TouchableOpacity>
        </View>

        {/* DRAG-TO-RIGHT PRIMARY STAGE ACTION */}
        {deliveryStage === "to_pickup" ? (
          <SwipeToConfirmSlider
            label="Confirm Package Picked Up"
            subLabel="Slide right at pickup"
            accentColor="#E11D48"
            textColor="#FFFFFF"
            isLoading={isSubmitting}
            onConfirm={handleConfirmPickup}
          />
        ) : (
          <SwipeToConfirmSlider
            label="Verify PIN & Complete"
            subLabel="Slide right at drop-off"
            accentColor="#10B981"
            textColor="#06090F"
            isLoading={isSubmitting}
            onConfirm={() => setPinModalVisible(true)}
          />
        )}
      </ScrollView>

      {/* DYNAMIC CANCEL ORDER MODAL */}
      <Modal
        visible={cancelModalVisible}
        animationType="slide"
        transparent
        statusBarTranslucent
        onRequestClose={() => !isCancelling && setCancelModalVisible(false)}
      >
        <View className="flex-1 justify-end bg-[#030712CC]">
          <View
            className="rounded-t-[32px] border-t border-slate-800 bg-[#090D16] p-5 shadow-2xl"
            style={{ paddingBottom: Math.max(insets.bottom + 12, 24) }}
          >
            <View className="mb-4 h-1.5 w-12 self-center rounded-full bg-slate-700" />

            <Text className="mb-1 text-lg font-black text-white">
              Cancel Delivery Run?
            </Text>
            <Text className="mb-4 text-xs text-slate-400">
              Select a reason to release Order #{order.id} dynamically.
            </Text>

            <View className="mb-5 gap-2">
              {CANCEL_REASONS.map((reason) => {
                const active = selectedCancelReason === reason;
                return (
                  <TouchableOpacity
                    key={reason}
                    onPress={() => setSelectedCancelReason(reason)}
                    disabled={isCancelling}
                    className={`flex-row items-center justify-between rounded-2xl border px-4 py-3 ${
                      active
                        ? "border-[#E11D48] bg-[#E11D48]/15"
                        : "border-slate-800 bg-[#111B2A]"
                    }`}
                    activeOpacity={0.8}
                  >
                    <Text
                      className={`text-xs font-bold ${
                        active ? "text-white" : "text-slate-300"
                      }`}
                    >
                      {reason}
                    </Text>
                    <Ionicons
                      name={active ? "radio-button-on" : "radio-button-off"}
                      size={18}
                      color={active ? "#E11D48" : "#64748B"}
                    />
                  </TouchableOpacity>
                );
              })}
            </View>

            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={() => setCancelModalVisible(false)}
                disabled={isCancelling}
                className="flex-1 items-center rounded-2xl border border-slate-800 bg-slate-900 py-3.5"
              >
                <Text className="text-xs font-bold text-slate-300">
                  Keep Running
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => submitOrderCancellation(selectedCancelReason)}
                disabled={isCancelling}
                className="flex-1 items-center rounded-2xl bg-[#E11D48] py-3.5 shadow-lg"
              >
                {isCancelling ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text className="text-xs font-black text-white">
                    Confirm Cancel
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* 4-DIGIT PIN VERIFICATION MODAL (Keyboard-Safe) */}
      <Modal
        visible={pinModalVisible}
        animationType="slide"
        transparent
        statusBarTranslucent
        onRequestClose={() => setPinModalVisible(false)}
      >
        <View
          className="flex-1 justify-end bg-[#030712CC]"
          style={{
            paddingBottom: keyboardHeight > 0 ? keyboardHeight + 48 : 0,
          }}
        >
          <View
            className="rounded-t-[32px] border-t border-slate-800 bg-[#090D16] p-5 shadow-2xl"
            style={{
              paddingBottom:
                keyboardHeight > 0 ? 16 : Math.max(insets.bottom + 12, 24),
            }}
          >
            <View className="mb-4 h-1.5 w-12 self-center rounded-full bg-slate-700" />

            <Text className="mb-1 text-lg font-black text-white">
              Enter Customer Delivery PIN
            </Text>
            <Text className="mb-4 text-xs text-slate-400">
              Ask the customer for their 4-digit confirmation PIN to finish
              drop-off.
            </Text>

            <View className="mb-4 items-center rounded-2xl border border-slate-800 bg-[#111B2A] p-4">
              <TextInput
                value={enteredPin}
                onChangeText={setEnteredPin}
                keyboardType="numeric"
                maxLength={4}
                autoFocus
                placeholder="• • • •"
                placeholderTextColor="#64748B"
                className="w-full text-center text-3xl font-black tracking-widest text-white"
              />
            </View>

            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={() => {
                  Keyboard.dismiss();
                  setPinModalVisible(false);
                }}
                className="flex-1 items-center rounded-2xl border border-slate-800 bg-slate-900 py-3.5"
              >
                <Text className="text-xs font-bold text-slate-400">Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleVerifyPin}
                disabled={isSubmitting}
                className="flex-1 items-center rounded-2xl bg-emerald-500 py-3.5 shadow-lg"
              >
                <Text className="text-xs font-black text-slate-950">
                  {isSubmitting ? "Verifying..." : "Verify & Complete"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* IN-APP CHAT MODAL WITH DYNAMIC READ RECEIPTS, QUICK REPLIES & KEYBOARD LIFT */}
      <Modal
        visible={chatModalVisible}
        animationType="slide"
        transparent
        statusBarTranslucent
        onRequestClose={() => {
          Keyboard.dismiss();
          setChatModalVisible(false);
        }}
      >
        <View
          className="flex-1 justify-end bg-[#030712CC]"
          style={{
            paddingBottom: keyboardHeight > 0 ? keyboardHeight + 56 : 0,
          }}
        >
          <View
            className="flex-col rounded-t-[32px] border-t border-slate-800 bg-[#090D16] p-5 shadow-2xl"
            style={{
              height: keyboardHeight > 0 ? "55%" : "74%",
              paddingBottom:
                keyboardHeight > 0 ? 16 : Math.max(insets.bottom + 12, 20),
            }}
          >
            <View className="mb-4 h-1.5 w-12 self-center rounded-full bg-slate-700" />

            <View className="mb-3 flex-row items-center justify-between border-b border-slate-800 pb-3">
              <View className="flex-row items-center gap-3">
                <View className="h-9 w-9 items-center justify-center rounded-full border border-sky-500/30 bg-sky-500/10">
                  <Ionicons name="chatbubble" size={16} color="#38BDF8" />
                </View>
                <View>
                  <Text className="text-sm font-black text-white">
                    {receiverName}
                  </Text>
                  <Text className="text-[10px] text-emerald-400">
                    Active Receiver • Live Sync
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                onPress={() => {
                  Keyboard.dismiss();
                  setChatModalVisible(false);
                }}
                className="p-1"
              >
                <Ionicons name="close" size={22} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            {/* MESSAGES LIST */}
            <ScrollView
              ref={chatScrollRef}
              className="mb-3 flex-1"
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              onContentSizeChange={() =>
                chatScrollRef.current?.scrollToEnd({ animated: true })
              }
            >
              {messages.length === 0 ? (
                <View className="items-center py-10">
                  <Text className="text-xs text-slate-500">
                    No messages yet. Tap a quick update below or type to{" "}
                    {receiverName}.
                  </Text>
                </View>
              ) : (
                messages.map((msg) => {
                  const isRiderMsg = msg.sender === "rider";
                  const readText = isRiderMsg
                    ? msg.isRead
                      ? `Read by ${receiverName}`
                      : `Sent • Unread`
                    : msg.isRead
                    ? "Read"
                    : "New";

                  return (
                    <View
                      key={msg.id}
                      className={`mb-3 max-w-[82%] ${
                        isRiderMsg ? "self-end items-end" : "self-start items-start"
                      }`}
                    >
                      <View
                        className={`rounded-2xl px-3.5 py-2.5 ${
                          isRiderMsg
                            ? "rounded-br-sm bg-[#E11D48]"
                            : "rounded-bl-sm border border-slate-800 bg-[#111B2A]"
                        }`}
                      >
                        <Text className="text-xs font-semibold leading-5 text-white">
                          {msg.text}
                        </Text>
                      </View>
                      <View className="mt-1 flex-row items-center gap-1.5 px-1">
                        <Text className="text-[9px] text-slate-500">
                          {msg.time}
                        </Text>
                        <Text className="text-[9px] text-slate-600">•</Text>
                        <Text
                          className={`text-[9px] font-bold ${
                            msg.isRead ? "text-emerald-400" : "text-slate-400"
                          }`}
                        >
                          {readText}
                        </Text>
                      </View>
                    </View>
                  );
                })
              )}
            </ScrollView>

            {/* ONE-TAP QUICK REPLY CHIPS FOR RIDERS */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              className="mb-2.5 max-h-8"
              keyboardShouldPersistTaps="handled"
            >
              <View className="flex-row gap-2">
                {QUICK_CHAT_REPLIES.map((preset) => (
                  <TouchableOpacity
                    key={preset}
                    onPress={() => handleSendMessage(preset)}
                    disabled={sendingMsg}
                    className="rounded-full border border-slate-800 bg-[#111B2A] px-3 py-1.5"
                    activeOpacity={0.8}
                  >
                    <Text className="text-[10px] font-bold text-slate-300">
                      {preset}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>

            {/* MESSAGE INPUT BAR */}
            <View className="flex-row items-center gap-2 rounded-2xl border border-slate-800 bg-[#111B2A] px-3 py-2">
              <TextInput
                value={inputText}
                onChangeText={setInputText}
                placeholder={`Message ${receiverName}...`}
                placeholderTextColor="#64748B"
                className="flex-1 text-xs font-semibold text-white"
                onSubmitEditing={() => handleSendMessage()}
                returnKeyType="send"
              />
              <TouchableOpacity
                onPress={() => handleSendMessage()}
                disabled={!inputText.trim() || sendingMsg}
                className={`h-9 w-9 items-center justify-center rounded-xl ${
                  inputText.trim() ? "bg-[#E11D48]" : "bg-slate-800"
                }`}
                activeOpacity={0.8}
              >
                {sendingMsg ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Ionicons name="send" size={15} color="#FFFFFF" />
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
