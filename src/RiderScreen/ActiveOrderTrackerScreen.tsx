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

const CANCEL_ENDPOINTS = (id: number) => [
  `orders/${id}/cancel/`,
  `orders/rider/${id}/cancel/`,
  `rider/orders/${id}/cancel/`,
];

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

  useEffect(() => {
    if (!chatModalVisible || !hasRealBackendOrder) return;
    fetchMessages().then(() => markMessagesAsRead());
    const timer = setInterval(fetchMessages, 3500);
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
  const handleSendMessage = async () => {
    const trimmed = inputText.trim();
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
    setInputText("");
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
        await axiosInstance.post(
          `orders/${resolvedOrderId}/pickup/`,
          {},
          { timeout: 10000 }
        );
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
            const res = await axiosInstance.post(
              path,
              { reason, cancel_reason: reason },
              { timeout: 10000 }
            );
            console.log("Cancel order success:", path, res.status, res.data);
            succeeded = true;
            break;
          } catch (err: any) {
            lastError = err;
            const status = err?.response?.status;
            console.log(
              "Cancel attempt failed:",
              path,
              status,
              err?.response?.data || err?.message
            );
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
        await axiosInstance.post(
          `orders/${resolvedOrderId}/complete/`,
          { dropoff_pin: enteredPin },
          { timeout: 10000 }
        );
      }

      Keyboard.dismiss();
      setPinModalVisible(false);
      setDeliveryStage("completed");

      Alert.alert(
        "Delivery Completed!",
        `You've successfully earned ${order.estimatedEarnings} for this dispatch run.`,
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
        className="absolute bottom-0 left-0 right-0 z-20 max-h-[65%] rounded-t-[32px] border-t border-slate-800 bg-[#090D16] px-5 pt-4"
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom + 20, 30),
        }}
        showsVerticalScrollIndicator={false}
      >
        <View className="mb-4 h-1.5 w-12 self-center rounded-full bg-slate-700" />

        {/* EARNINGS & STATUS */}
        <View className="mb-4 flex-row items-center justify-between rounded-2xl border border-slate-800 bg-[#111B2A] p-4">
          <View>
            <Text className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Total Payout
            </Text>
            <Text className="mt-0.5 text-xl font-black text-emerald-400">
              {order.estimatedEarnings}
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
          </View>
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

        {/* PRIMARY STAGE ACTION */}
        {deliveryStage === "to_pickup" ? (
          <TouchableOpacity
            onPress={handleConfirmPickup}
            disabled={isSubmitting}
            className="mb-3 items-center rounded-2xl bg-[#E11D48] py-4 shadow-lg"
            activeOpacity={0.85}
          >
            <Text className="text-sm font-black text-white">
              {isSubmitting ? "Updating..." : "Confirm Package Picked Up"}
            </Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={() => setPinModalVisible(true)}
            disabled={isSubmitting}
            className="mb-3 items-center rounded-2xl bg-emerald-500 py-4 shadow-lg"
            activeOpacity={0.85}
          >
            <Text className="text-sm font-black text-slate-950">
              Verify PIN & Complete Delivery
            </Text>
          </TouchableOpacity>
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

      {/* IN-APP CHAT MODAL WITH DYNAMIC READ RECEIPTS & KEYBOARD LIFT */}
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
              height: keyboardHeight > 0 ? "50%" : "72%",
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
                    Active Receiver • Live Read Status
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
                    No messages yet. Send a quick update to {receiverName}.
                  </Text>
                </View>
              ) : (
                messages.map((msg) => {
                  const isRiderMsg = msg.sender === "rider";
                  const readText = isRiderMsg
                    ? msg.isRead
                      ? `Read by ${receiverName}`
                      : `Sent • Unread by ${receiverName}`
                    : msg.isRead
                    ? "Read by Rider"
                    : "Delivered • Unread by Rider";

                  return (
                    <View
                      key={msg.id}
                      className={`mb-3 max-w-[82%] rounded-2xl p-3.5 ${
                        isRiderMsg
                          ? "self-end rounded-br-none bg-[#E11D48]"
                          : "self-start rounded-bl-none border border-slate-800 bg-[#111B2A]"
                      }`}
                    >
                      <Text className="text-xs text-white">{msg.text}</Text>

                      <View className="mt-1.5 flex-row items-center justify-end gap-1.5">
                        <Text
                          className={`text-[9px] font-semibold ${
                            isRiderMsg
                              ? msg.isRead
                                ? "text-emerald-200"
                                : "text-rose-200/80"
                              : msg.isRead
                              ? "text-sky-400"
                              : "text-slate-400"
                          }`}
                        >
                          {readText}
                        </Text>
                        <Text
                          className={`text-[9px] ${
                            isRiderMsg ? "text-rose-200/70" : "text-slate-500"
                          }`}
                        >
                          • {msg.time}
                        </Text>
                        <Ionicons
                          name={msg.isRead ? "checkmark-done" : "checkmark"}
                          size={12}
                          color={
                            msg.isRead
                              ? isRiderMsg
                                ? "#6EE7B7"
                                : "#38BDF8"
                              : isRiderMsg
                              ? "#FECDD3"
                              : "#64748B"
                          }
                        />
                      </View>
                    </View>
                  );
                })
              )}
            </ScrollView>

            {/* INPUT ROW */}
            <View className="flex-row items-center gap-2 border-t border-slate-800 pt-2.5">
              <TextInput
                value={inputText}
                onChangeText={setInputText}
                placeholder={`Message ${receiverName}...`}
                placeholderTextColor="#64748B"
                returnKeyType="send"
                onSubmitEditing={handleSendMessage}
                className="flex-1 rounded-2xl border border-slate-800 bg-[#111B2A] px-4 py-3 text-xs text-white"
              />
              <TouchableOpacity
                onPress={handleSendMessage}
                disabled={sendingMsg || !inputText.trim()}
                className={`h-11 w-11 items-center justify-center rounded-2xl shadow-lg ${
                  inputText.trim() ? "bg-[#E11D48]" : "bg-slate-800"
                }`}
                activeOpacity={0.85}
              >
                {sendingMsg ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Ionicons name="send" size={16} color="#FFFFFF" />
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
