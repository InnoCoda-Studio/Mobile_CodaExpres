import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  Alert,
  RefreshControl,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Clipboard,
  AppState,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as WebBrowser from "expo-web-browser";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import axiosInstance from "../api/client";

type Props = {
  onBack?: () => void;
};

type TopupMethod = "OPAY" | "TRANSFER" | "BANK_CONNECT";

interface WalletState {
  balance: string;
  minimum_float: string;
  commission_percent: number;
  preferred_topup_method: TopupMethod | null;
  is_frozen: boolean;
  can_accept_orders: boolean;
}

const PENDING_TOPUP_REF_KEY = "@codaexpress:pending_topup_reference";

const METHOD_OPTIONS: {
  key: TopupMethod;
  label: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
}[] = [
  {
    key: "OPAY",
    label: "OPay",
    description: "Instant OPay or quick mobile checkout",
    icon: "phone-portrait-outline",
    color: "#10B981",
  },
  {
    key: "TRANSFER",
    label: "Bank Transfer",
    description: "Pay via transfer checkout & verify reference",
    icon: "swap-horizontal-outline",
    color: "#38BDF8",
  },
  {
    key: "BANK_CONNECT",
    label: "Connect Bank",
    description: "Pay directly through Paystack bank checkout",
    icon: "business-outline",
    color: "#F59E0B",
  },
];

function formatNaira(value: string | number): string {
  const num = typeof value === "string" ? parseFloat(value) : value;
  if (Number.isNaN(num)) return "₦0.00";
  return `₦${num.toLocaleString("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function WalletScreen({ onBack = () => {} }: Props) {
  const insets = useSafeAreaInsets();

  const [wallet, setWallet] = useState<WalletState>({
    balance: "0.00",
    minimum_float: "500.00",
    commission_percent: 15,
    preferred_topup_method: null,
    is_frozen: false,
    can_accept_orders: false,
  });

  const [selectedMethod, setSelectedMethod] = useState<TopupMethod | null>(null);
  const [methodModal, setMethodModal] = useState(false);
  const [topUpModal, setTopUpModal] = useState(false);
  const [topUpAmount, setTopUpAmount] = useState("2000");

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingReference, setPendingReference] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const appStateRef = useRef(AppState.currentState);
  const verifyingRef = useRef(false);

  const virtualAccount = "9012345678";

  const persistPendingReference = useCallback(async (refValue: string | null) => {
    setPendingReference(refValue);
    try {
      if (refValue) {
        await AsyncStorage.setItem(PENDING_TOPUP_REF_KEY, refValue);
      } else {
        await AsyncStorage.removeItem(PENDING_TOPUP_REF_KEY);
      }
    } catch (err) {
      console.log("Failed to persist pending reference:", err);
    }
  }, []);

  const fetchWallet = useCallback(async (pullRefresh = false) => {
    if (pullRefresh) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }

    try {
      const res = await axiosInstance.get("orders/wallet/", { timeout: 10000 });
      const data = res.data || {};
      const savedMethod: TopupMethod | null = data.preferred_topup_method || null;

      setWallet({
        balance: String(data.balance ?? "0.00"),
        minimum_float: String(data.minimum_float ?? "500.00"),
        commission_percent:
          typeof data.commission_percent === "number" ? data.commission_percent : 15,
        preferred_topup_method: savedMethod,
        is_frozen: Boolean(data.is_frozen),
        can_accept_orders: Boolean(data.can_accept_orders),
      });

      if (savedMethod) {
        setSelectedMethod(savedMethod);
      }
    } catch (err: any) {
      console.log("Failed to load wallet:", err?.response?.data || err?.message || err);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  const handleVerifyPayment = useCallback(
    async (reference: string, silentIfUnpaid = false) => {
      if (!reference || verifyingRef.current) return;
      verifyingRef.current = true;
      setIsSubmitting(true);

      try {
        const res = await axiosInstance.post(
          "orders/wallet/topup/verify/",
          { reference },
          { timeout: 12000 }
        );
        await persistPendingReference(null);
        await fetchWallet(false);
        Alert.alert(
          "Wallet Credited",
          `${formatNaira(res.data?.credited_amount ?? 0)} has been added to your wallet.`
        );
      } catch (err: any) {
        const status = err?.response?.status;
        if (status === 404) {
          await persistPendingReference(null);
        }
        const msg =
          err?.response?.data?.error ||
          err?.response?.data?.detail ||
          "Payment not verified yet. Complete payment in your browser, then tap Verify.";
        await fetchWallet(false);
        if (!silentIfUnpaid) {
          Alert.alert("Verification Pending", msg);
        }
      } finally {
        verifyingRef.current = false;
        setIsSubmitting(false);
      }
    },
    [fetchWallet, persistPendingReference]
  );

  // Load saved pendingReference on mount/reopen and verify automatically
  useEffect(() => {
    let active = true;
    fetchWallet(false);

    (async () => {
      try {
        const savedRef = await AsyncStorage.getItem(PENDING_TOPUP_REF_KEY);
        if (!active || !savedRef) return;
        setPendingReference(savedRef);
        await handleVerifyPayment(savedRef, true);
      } catch (err) {
        console.log("Failed to read pending reference on mount:", err);
      }
    })();

    const guard = setTimeout(() => {
      if (active) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }, 8000);

    return () => {
      active = false;
      clearTimeout(guard);
    };
  }, [fetchWallet, handleVerifyPayment]);

  // Automatically verify pendingReference when returning from background
  useEffect(() => {
    const subscription = AppState.addEventListener("change", async (nextAppState) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextAppState;

      const returningToForeground =
        (prevState === "background" || prevState === "inactive") &&
        nextAppState === "active";

      if (!returningToForeground || verifyingRef.current) return;

      let refToCheck = pendingReference;
      if (!refToCheck) {
        try {
          refToCheck = await AsyncStorage.getItem(PENDING_TOPUP_REF_KEY);
          if (refToCheck) {
            setPendingReference(refToCheck);
          }
        } catch (err) {
          console.log("Failed to read pending reference on AppState change:", err);
        }
      }

      if (refToCheck && !verifyingRef.current) {
        handleVerifyPayment(refToCheck, true);
      }
    });

    return () => {
      subscription.remove();
    };
  }, [pendingReference, handleVerifyPayment]);

  const handleSelectMethod = async (method: TopupMethod) => {
    setSelectedMethod(method);
    setWallet((prev) => ({ ...prev, preferred_topup_method: method }));
    setMethodModal(false);
    setTopUpModal(true);

    try {
      await axiosInstance.post(
        "orders/wallet/topup/method/",
        { method },
        { timeout: 10000 }
      );
    } catch (err) {
      console.log("Failed to save preferred method:", err);
    }
  };

  const handleTopUpPress = () => {
    if (!selectedMethod) {
      setMethodModal(true);
      return;
    }
    setTopUpModal(true);
  };

  const handleChangeMethod = () => {
    setTopUpModal(false);
    setMethodModal(true);
  };

  const handleStartPaystackTopUp = async () => {
    const cleaned = topUpAmount.replace(/,/g, "").trim();
    const numericAmount = parseFloat(cleaned);

    if (!cleaned || Number.isNaN(numericAmount) || numericAmount < 100) {
      Alert.alert("Minimum Amount", "Enter an amount of at least ₦100.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await axiosInstance.post(
        "orders/wallet/topup/init/",
        {
          amount: numericAmount,
          method: selectedMethod || "BANK_CONNECT",
        },
        { timeout: 12000 }
      );

      const { authorization_url, reference } = res.data || {};
      if (!authorization_url || !reference) {
        Alert.alert("Checkout Error", "Could not initialize Paystack payment.");
        return;
      }

      const refStr = String(reference);
      await persistPendingReference(refStr);
      setTopUpModal(false);
      setIsSubmitting(false);

      await WebBrowser.openBrowserAsync(String(authorization_url));
      await handleVerifyPayment(refStr, false);
    } catch (err: any) {
      const msg =
        err?.response?.data?.error ||
        err?.response?.data?.detail ||
        "Unable to start Paystack checkout right now.";
      Alert.alert("Top-Up Failed", msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyAccount = () => {
    Clipboard.setString(virtualAccount);
    setCopied(true);
    Alert.alert("Copied", "Account number copied to clipboard.");
    setTimeout(() => setCopied(false), 3000);
  };

  const balanceNum = parseFloat(wallet.balance) || 0;
  const minFloatNum = parseFloat(wallet.minimum_float) || 500;
  const isReady = !wallet.is_frozen && balanceNum >= minFloatNum;
  const activeMethod = METHOD_OPTIONS.find((m) => m.key === selectedMethod) || null;

  return (
    <View className="flex-1 bg-[#05080E]" style={{ paddingTop: insets.top }}>
      {/* HEADER */}
      <View className="flex-row items-center justify-between px-5 py-4 bg-[#090E18] border-b border-slate-800">
        <TouchableOpacity
          onPress={onBack}
          className="w-10 h-10 rounded-2xl bg-[#111C2D] border border-slate-800 items-center justify-center"
          activeOpacity={0.8}
        >
          <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
        </TouchableOpacity>

        <Text className="text-white text-base font-black">Rider Prepaid Wallet</Text>

        <View className="w-10 h-10 rounded-2xl bg-[#E11D48]/10 border border-[#E11D48]/30 items-center justify-center">
          <Ionicons name="wallet-outline" size={20} color="#E11D48" />
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => fetchWallet(true)}
            tintColor="#E11D48"
          />
        }
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 18, paddingBottom: 40 }}
      >
        {pendingReference ? (
          <View className="bg-amber-500/10 border border-amber-400/40 rounded-3xl p-4 mb-5 flex-row items-center justify-between gap-3">
            <View className="flex-1">
              <Text className="text-amber-300 text-xs font-black">
                Checking Payment Status
              </Text>
              <Text className="text-slate-300 text-[11px] mt-1">
                Verifies right after checkout closes or when you reopen. Tap Verify to retry now.
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => handleVerifyPayment(pendingReference, false)}
              disabled={isSubmitting}
              className="bg-amber-400 px-4 py-2.5 rounded-2xl"
              activeOpacity={0.85}
            >
              <Text className="text-slate-950 text-xs font-black">
                {isSubmitting ? "Checking..." : "Verify"}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {isLoading && balanceNum === 0 ? (
          <View className="py-16 items-center justify-center">
            <ActivityIndicator size="large" color="#E11D48" />
            <Text className="text-slate-400 text-xs font-semibold mt-3">
              Loading wallet...
            </Text>
          </View>
        ) : (
          <>
            {/* MAIN WALLET CARD */}
            <View className="bg-[#111B2A] border border-slate-800 rounded-[28px] p-5 mb-5">
              <View className="flex-row items-center justify-between mb-1">
                <Text className="text-slate-400 text-[10px] font-extrabold uppercase tracking-widest">
                  Active Wallet Balance
                </Text>
                <View
                  className={`px-3 py-1 rounded-full border ${
                    isReady
                      ? "bg-emerald-500/10 border-emerald-500/30"
                      : "bg-amber-500/10 border-amber-500/30"
                  }`}
                >
                  <Text
                    className={`text-[10px] font-extrabold ${
                      isReady ? "text-emerald-400" : "text-amber-400"
                    }`}
                  >
                    {wallet.is_frozen
                      ? "Frozen"
                      : isReady
                      ? "Ready for Trips"
                      : `Min ${formatNaira(minFloatNum)}`}
                  </Text>
                </View>
              </View>

              <Text className="text-white text-3xl font-black mb-4">
                {formatNaira(wallet.balance)}
              </Text>

              {/* SAVED METHOD ROW */}
              <View className="flex-row items-center justify-between bg-[#090D16] border border-slate-800 px-3.5 py-3 rounded-2xl mb-4">
                <View className="flex-1 mr-2">
                  <Text className="text-slate-500 text-[10px] font-bold uppercase">
                    Top-Up Method
                  </Text>
                  <Text className="text-white text-xs font-extrabold mt-0.5">
                    {activeMethod ? activeMethod.label : "Not selected yet"}
                  </Text>
                </View>

                <TouchableOpacity
                  onPress={handleChangeMethod}
                  className="bg-slate-800 border border-slate-700 px-3 py-1.5 rounded-xl"
                  activeOpacity={0.8}
                >
                  <Text className="text-sky-400 text-xs font-extrabold">Change</Text>
                </TouchableOpacity>
              </View>

              <View className="bg-[#090D16] border border-slate-800/80 p-3.5 rounded-2xl mb-4 flex-row items-center gap-3">
                <Ionicons name="information-circle-outline" size={20} color="#38BDF8" />
                <Text className="text-slate-400 text-xs flex-1">
                  Keep at least {formatNaira(minFloatNum)} available to accept orders.
                  Platform commission ({wallet.commission_percent}%) is deducted automatically.
                </Text>
              </View>

              <TouchableOpacity
                onPress={handleTopUpPress}
                disabled={isSubmitting}
                className="bg-[#E11D48] py-4 rounded-2xl items-center justify-center flex-row gap-2"
                activeOpacity={0.85}
              >
                {isSubmitting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Ionicons name="add-circle-outline" size={20} color="#FFFFFF" />
                    <Text className="text-white font-black text-sm">
                      {activeMethod ? `Top Up via ${activeMethod.label}` : "Top Up Wallet"}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>

            {/* VIRTUAL ACCOUNT CARD */}
            <View className="bg-[#111B2A] border border-slate-800 rounded-[28px] p-5">
              <Text className="text-white text-sm font-extrabold mb-1">
                Instant Bank Deposit Account
              </Text>
              <Text className="text-slate-400 text-xs mb-4">
                Use Paystack above for instant checkout or copy the deposit details below.
              </Text>

              <View className="bg-[#090D16] border border-slate-800 p-4 rounded-2xl flex-row items-center justify-between">
                <View>
                  <Text className="text-slate-500 text-[10px] font-bold uppercase tracking-wider">
                    Moniepoint Microfinance
                  </Text>
                  <Text className="text-white text-lg font-black tracking-widest mt-0.5">
                    {virtualAccount}
                  </Text>
                  <Text className="text-slate-400 text-xs mt-0.5">
                    CodaExpress Rider Wallet
                  </Text>
                </View>

                <TouchableOpacity
                  onPress={handleCopyAccount}
                  className="bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 rounded-xl"
                  activeOpacity={0.8}
                >
                  <Text className="text-emerald-400 text-xs font-bold">
                    {copied ? "Copied" : "Copy"}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </>
        )}
      </ScrollView>

      {/* FIRST-TIME / CHANGE METHOD MODAL */}
      <Modal
        visible={methodModal}
        animationType="slide"
        transparent
        onRequestClose={() => setMethodModal(false)}
      >
        <View className="flex-1 bg-[#030712CC] justify-end">
          <View
            className="bg-[#090D16] rounded-t-[32px] border-t border-slate-800 p-5"
            style={{ paddingBottom: Math.max(insets.bottom + 10, 20) }}
          >
            <View className="w-12 h-1.5 rounded-full bg-slate-700 self-center mb-4" />

            <Text className="text-white text-lg font-black mb-1">
              Choose Top-Up Method
            </Text>
            <Text className="text-slate-400 text-xs mb-4">
              Select how you prefer to fund your wallet. Tap Change anytime to switch.
            </Text>

            {METHOD_OPTIONS.map((opt) => (
              <TouchableOpacity
                key={opt.key}
                onPress={() => handleSelectMethod(opt.key)}
                className={`p-4 rounded-2xl border mb-3 flex-row items-center gap-3.5 bg-[#111B2A] ${
                  selectedMethod === opt.key ? "border-[#E11D48]" : "border-slate-800"
                }`}
                activeOpacity={0.85}
              >
                <View className="w-11 h-11 rounded-2xl bg-[#090D16] border border-slate-800 items-center justify-center">
                  <Ionicons name={opt.icon} size={22} color={opt.color} />
                </View>
                <View className="flex-1">
                  <Text className="text-white text-sm font-black">{opt.label}</Text>
                  <Text className="text-slate-400 text-xs mt-0.5">{opt.description}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
              </TouchableOpacity>
            ))}

            <TouchableOpacity
              onPress={() => setMethodModal(false)}
              className="bg-slate-900 border border-slate-800 py-3.5 rounded-2xl items-center mt-1"
            >
              <Text className="text-slate-400 font-bold text-xs">Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* AMOUNT MODAL */}
      <Modal
        visible={topUpModal}
        animationType="slide"
        transparent
        onRequestClose={() => setTopUpModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          className="flex-1 bg-[#030712CC] justify-end"
        >
          <View
            className="bg-[#090D16] rounded-t-[32px] border-t border-slate-800 p-5"
            style={{ paddingBottom: Math.max(insets.bottom + 10, 20) }}
          >
            <View className="w-12 h-1.5 rounded-full bg-slate-700 self-center mb-4" />

            <View className="flex-row items-center justify-between mb-1">
              <Text className="text-white text-lg font-black">Top Up Balance</Text>
              <TouchableOpacity
                onPress={handleChangeMethod}
                className="bg-slate-800 border border-slate-700 px-3 py-1 rounded-xl"
              >
                <Text className="text-sky-400 text-xs font-extrabold">Change</Text>
              </TouchableOpacity>
            </View>

            <Text className="text-slate-400 text-xs mb-4">
              Via {activeMethod ? activeMethod.label : "Paystack"} • Min ₦100
            </Text>

            <View className="bg-[#111B2A] border border-slate-800 rounded-2xl p-4 mb-4">
              <Text className="text-slate-400 text-[10px] font-bold uppercase mb-1">
                Amount (₦)
              </Text>
              <TextInput
                value={topUpAmount}
                onChangeText={setTopUpAmount}
                keyboardType="numeric"
                className="text-white text-2xl font-black"
              />
            </View>

            <View className="flex-row gap-2 mb-5">
              {["1000", "2000", "5000", "10000"].map((amt) => (
                <TouchableOpacity
                  key={amt}
                  onPress={() => setTopUpAmount(amt)}
                  className={`flex-1 py-2.5 rounded-xl border items-center ${
                    topUpAmount === amt
                      ? "bg-[#E11D48]/20 border-[#E11D48]"
                      : "bg-[#111B2A] border-slate-800"
                  }`}
                >
                  <Text className="text-white text-xs font-bold">
                    ₦{parseInt(amt, 10).toLocaleString()}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={() => setTopUpModal(false)}
                className="flex-1 bg-slate-900 border border-slate-800 py-3.5 rounded-2xl items-center"
              >
                <Text className="text-slate-400 font-bold text-xs">Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleStartPaystackTopUp}
                disabled={isSubmitting}
                className="flex-1 bg-[#E11D48] py-3.5 rounded-2xl items-center"
              >
                <Text className="text-white font-black text-xs">
                  {isSubmitting ? "Starting..." : "Continue to Pay"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}