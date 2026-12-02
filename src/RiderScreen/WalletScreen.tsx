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
  Linking,
  Clipboard,
  AppState,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import axiosInstance from "../api/client";

type Props = {
  onBack?: () => void;
};

type TopupMethod = "TRANSFER" | "BANK_CONNECT";

interface WalletPayload {
  balance: string;
  minimum_float: string;
  commission_rate: string;
  commission_percent: number;
  preferred_topup_method: TopupMethod | null;
  is_frozen: boolean;
  can_accept_orders: boolean;
}

const PENDING_TOPUP_REF_KEY = "@codaexpress:pending_topup_reference";

const METHOD_OPTIONS: {
  key: TopupMethod;
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
  accent: string;
}[] = [
  {
    key: "TRANSFER",
    title: "Bank Transfer",
    subtitle: "Dedicated transfer checkout & instant reference check",
    icon: "swap-horizontal-outline",
    accent: "#38BDF8",
  },
  {
    key: "BANK_CONNECT",
    title: "Connect Bank",
    subtitle: "Pay directly through Paystack bank checkout",
    icon: "business-outline",
    accent: "#F59E0B",
  },
];

function formatNaira(val: string | number): string {
  const num = typeof val === "string" ? parseFloat(val) : val;
  if (Number.isNaN(num)) return "₦0.00";
  return `₦${num.toLocaleString("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function normalizeSavedMethod(raw: unknown): TopupMethod | null {
  if (raw === "TRANSFER" || raw === "BANK_CONNECT") return raw;
  if (raw === "OPAY") return "TRANSFER";
  return null;
}

export default function WalletScreen({ onBack = () => {} }: Props) {
  const insets = useSafeAreaInsets();

  const [wallet, setWallet] = useState<WalletPayload>({
    balance: "0.00",
    minimum_float: "500.00",
    commission_rate: "0.15",
    commission_percent: 15,
    preferred_topup_method: null,
    is_frozen: false,
    can_accept_orders: false,
  });

  const [selectedMethod, setSelectedMethod] = useState<TopupMethod | null>(null);
  const [methodModal, setMethodModal] = useState(false);
  const [topUpModal, setTopUpModal] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [topUpAmount, setTopUpAmount] = useState("2000");
  const [isProcessingPaystack, setIsProcessingPaystack] = useState(false);
  const [pendingReference, setPendingReference] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const appStateRef = useRef(AppState.currentState);
  const verifyingRef = useRef(false);

  const virtualAccount = "9012345678";

  const persistPendingReference = useCallback(async (refVal: string | null) => {
    setPendingReference(refVal);
    try {
      if (refVal) {
        await AsyncStorage.setItem(PENDING_TOPUP_REF_KEY, refVal);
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
      const savedMethod = normalizeSavedMethod(data.preferred_topup_method);

      setWallet({
        balance: String(data.balance ?? "0.00"),
        minimum_float: String(data.minimum_float ?? "500.00"),
        commission_rate: String(data.commission_rate ?? "0.15"),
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
      console.log("Failed to fetch wallet:", err?.response?.data || err);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  const verifyReference = useCallback(
    async (reference: string, silentIfUnpaid = false) => {
      if (!reference || verifyingRef.current) return;
      verifyingRef.current = true;
      setIsProcessingPaystack(true);

      try {
        const verifyRes = await axiosInstance.post(
          "orders/wallet/topup/verify/",
          { reference },
          { timeout: 12000 }
        );
        await persistPendingReference(null);
        await fetchWallet(false);
        const credited = verifyRes.data?.credited_amount ?? 0;
        Alert.alert(
          "Wallet Funded",
          `${formatNaira(credited)} has been added to your CodaExpress rider wallet.`
        );
      } catch (err: any) {
        if (err?.response?.status === 404) {
          await persistPendingReference(null);
        }
        const msg =
          err?.response?.data?.error ||
          err?.response?.data?.detail ||
          "Payment not verified yet. If you completed payment, tap Verify again.";
        await fetchWallet(false);
        if (!silentIfUnpaid) {
          Alert.alert("Verification Status", msg);
        }
      } finally {
        verifyingRef.current = false;
        setIsProcessingPaystack(false);
      }
    },
    [fetchWallet, persistPendingReference]
  );

  useEffect(() => {
    let active = true;
    fetchWallet(false);

    (async () => {
      try {
        const savedRef = await AsyncStorage.getItem(PENDING_TOPUP_REF_KEY);
        if (!active || !savedRef) return;
        setPendingReference(savedRef);
        await verifyReference(savedRef, true);
      } catch (err) {
        console.log("Failed to read saved topup reference:", err);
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
  }, [fetchWallet, verifyReference]);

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
          console.log("Failed to read pending reference on AppState:", err);
        }
      }

      if (refToCheck && !verifyingRef.current) {
        verifyReference(refToCheck, true);
      }
    });

    return () => {
      subscription.remove();
    };
  }, [pendingReference, verifyReference]);

  const savePreferredMethod = async (method: TopupMethod) => {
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
      console.log("Failed to persist top-up method:", err);
    }
  };

  const handleOpenTopUpFlow = () => {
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

  const handleCopyAccount = () => {
    Clipboard.setString(virtualAccount);
    setCopied(true);
    Alert.alert("Copied!", "Virtual account number copied to clipboard.");
    setTimeout(() => setCopied(false), 3000);
  };

  const handlePaystackTopUp = async () => {
    const cleaned = topUpAmount.replace(/,/g, "").trim();
    const numericAmount = parseFloat(cleaned);

    if (!cleaned || Number.isNaN(numericAmount) || numericAmount < 100) {
      Alert.alert("Minimum Top-Up", "Enter a valid top-up amount of at least ₦100.");
      return;
    }

    setIsProcessingPaystack(true);
    try {
      const initRes = await axiosInstance.post(
        "orders/wallet/topup/init/",
        {
          amount: numericAmount,
          method: selectedMethod || "BANK_CONNECT",
        },
        { timeout: 12000 }
      );

      const { authorization_url, reference } = initRes.data || {};
      if (!authorization_url || !reference) {
        Alert.alert("Payment Error", "Could not start Paystack checkout.");
        return;
      }

      await persistPendingReference(String(reference));
      setTopUpModal(false);

      const canOpen = await Linking.canOpenURL(authorization_url);
      if (!canOpen) {
        Alert.alert("Browser Error", "Unable to open Paystack checkout page.");
        return;
      }

      await Linking.openURL(authorization_url);
    } catch (err: any) {
      const msg =
        err?.response?.data?.error ||
        err?.response?.data?.detail ||
        "Could not start Paystack top-up. Please try again.";
      Alert.alert("Top-Up Error", msg);
    } finally {
      setIsProcessingPaystack(false);
    }
  };

  const balanceNum = parseFloat(wallet.balance) || 0;
  const minFloatNum = parseFloat(wallet.minimum_float) || 500;
  const hasSufficientFloat = !wallet.is_frozen && balanceNum >= minFloatNum;
  const activeMethodMeta = METHOD_OPTIONS.find((m) => m.key === selectedMethod) || null;

  return (
    <View className="flex-1 bg-[#05080E]" style={{ paddingTop: insets.top }}>
      {/* TOP BAR */}
      <View className="flex-row items-center justify-between px-5 py-4 bg-[#090E18] border-b border-slate-800/90">
        <TouchableOpacity
          onPress={onBack}
          className="w-10 h-10 rounded-2xl bg-[#111C2D] border border-slate-800 items-center justify-center"
          activeOpacity={0.8}
        >
          <Ionicons name="arrow-back" size={20} color="#F8FAFC" />
        </TouchableOpacity>

        <View className="items-center">
          <Text className="text-white text-base font-black tracking-tight">
            Rider Wallet
          </Text>
          <Text className="text-slate-400 text-[10px] font-semibold">
            Prepaid Dispatch Float
          </Text>
        </View>

        <TouchableOpacity
          onPress={() => fetchWallet(true)}
          className="w-10 h-10 rounded-2xl bg-[#111C2D] border border-slate-800 items-center justify-center"
          activeOpacity={0.8}
        >
          <Ionicons name="refresh-outline" size={19} color="#38BDF8" />
        </TouchableOpacity>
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
                Checkout In Progress
              </Text>
              <Text className="text-slate-300 text-[11px] mt-1 leading-4">
                Verifies automatically when you return or reopen. Tap Verify to retry now.
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => verifyReference(pendingReference, false)}
              disabled={isProcessingPaystack}
              className="bg-amber-400 px-4 py-2.5 rounded-2xl"
              activeOpacity={0.85}
            >
              <Text className="text-slate-950 text-xs font-black">
                {isProcessingPaystack ? "Checking..." : "Verify"}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {isLoading && balanceNum === 0 ? (
          <View className="py-16 items-center justify-center">
            <ActivityIndicator size="large" color="#E11D48" />
            <Text className="text-slate-400 text-xs font-semibold mt-3">
              Syncing wallet balance...
            </Text>
          </View>
        ) : (
          <>
            {/* HERO BALANCE CARD */}
            <View className="bg-[#101A2B] border border-slate-800 rounded-[28px] p-5 mb-5">
              <View className="flex-row items-center justify-between mb-2">
                <Text className="text-slate-400 text-[11px] font-extrabold uppercase tracking-widest">
                  Available Float
                </Text>
                <View
                  className={`px-3 py-1 rounded-full border ${
                    hasSufficientFloat
                      ? "bg-emerald-500/10 border-emerald-500/30"
                      : "bg-amber-500/10 border-amber-500/30"
                  }`}
                >
                  <Text
                    className={`text-[10px] font-extrabold ${
                      hasSufficientFloat ? "text-emerald-400" : "text-amber-400"
                    }`}
                  >
                    {wallet.is_frozen
                      ? "Account Frozen"
                      : hasSufficientFloat
                      ? "Active for Orders"
                      : `Min ${formatNaira(minFloatNum)}`}
                  </Text>
                </View>
              </View>

              <Text className="text-white text-4xl font-black tracking-tight mb-4">
                {formatNaira(wallet.balance)}
              </Text>

              {/* METRICS ROW */}
              <View className="flex-row gap-3 mb-4">
                <View className="flex-1 bg-[#080D16] border border-slate-800/90 rounded-2xl p-3.5">
                  <Text className="text-slate-500 text-[10px] font-bold uppercase">
                    Min Float
                  </Text>
                  <Text className="text-white text-sm font-black mt-1">
                    {formatNaira(minFloatNum)}
                  </Text>
                </View>

                <View className="flex-1 bg-[#080D16] border border-slate-800/90 rounded-2xl p-3.5">
                  <Text className="text-slate-500 text-[10px] font-bold uppercase">
                    Commission
                  </Text>
                  <Text className="text-white text-sm font-black mt-1">
                    {wallet.commission_percent}% / trip
                  </Text>
                </View>
              </View>

              {/* TOP-UP METHOD SELECTOR */}
              <View className="flex-row items-center justify-between bg-[#080D16] border border-slate-800/90 px-4 py-3 rounded-2xl mb-4">
                <View className="flex-row items-center gap-3 flex-1 mr-2">
                  <View className="w-9 h-9 rounded-xl bg-[#111C2D] border border-slate-800 items-center justify-center">
                    <Ionicons
                      name={activeMethodMeta ? activeMethodMeta.icon : "card-outline"}
                      size={18}
                      color={activeMethodMeta ? activeMethodMeta.accent : "#94A3B8"}
                    />
                  </View>
                  <View className="flex-1">
                    <Text className="text-slate-500 text-[10px] font-bold uppercase">
                      Top-Up Method
                    </Text>
                    <Text className="text-white text-xs font-extrabold mt-0.5">
                      {activeMethodMeta ? activeMethodMeta.title : "Not selected yet"}
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  onPress={handleChangeMethod}
                  className="bg-[#142238] border border-sky-500/30 px-3.5 py-2 rounded-xl"
                  activeOpacity={0.8}
                >
                  <Text className="text-sky-400 text-xs font-extrabold">Change</Text>
                </TouchableOpacity>
              </View>

              {/* PRIMARY CTA */}
              <TouchableOpacity
                onPress={handleOpenTopUpFlow}
                disabled={isProcessingPaystack}
                className="bg-[#E11D48] py-4 rounded-2xl items-center justify-center flex-row gap-2"
                activeOpacity={0.85}
              >
                {isProcessingPaystack ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Ionicons name="add-circle" size={20} color="#FFFFFF" />
                    <Text className="text-white font-black text-sm">
                      {activeMethodMeta
                        ? `Top Up via ${activeMethodMeta.title}`
                        : "Select Top-Up Method"}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>

            {/* FLOAT & COMMISSION NOTE */}
            <View className="bg-[#101A2B]/80 border border-slate-800/80 rounded-3xl p-4 mb-5 flex-row items-start gap-3">
              <Ionicons
                name="shield-checkmark-outline"
                size={20}
                color="#38BDF8"
                style={{ marginTop: 1 }}
              />
              <Text className="text-slate-400 text-xs flex-1 leading-5">
                Keep at least {formatNaira(minFloatNum)} available to accept dispatch
                requests. Your {wallet.commission_percent}% platform fee is settled
                automatically when an order completes.
              </Text>
            </View>

            {/* VIRTUAL ACCOUNT CARD */}
            <View className="bg-[#101A2B] border border-slate-800 rounded-[28px] p-5">
              <View className="flex-row items-center justify-between mb-1">
                <Text className="text-white text-sm font-black">
                  Direct Deposit Account
                </Text>
                <Text className="text-emerald-400 text-[11px] font-bold">
                  Moniepoint MFB
                </Text>
              </View>
              <Text className="text-slate-400 text-xs mb-4 leading-4">
                Use Paystack above for instant checkout or copy the account details below.
              </Text>

              <View className="bg-[#080D16] border border-slate-800 p-4 rounded-2xl flex-row items-center justify-between">
                <View>
                  <Text className="text-slate-500 text-[10px] font-bold uppercase tracking-wider">
                    Account Number
                  </Text>
                  <Text className="text-white text-xl font-black tracking-widest mt-1">
                    {virtualAccount}
                  </Text>
                  <Text className="text-slate-400 text-xs mt-1">
                    CodaExpress Rider Float
                  </Text>
                </View>

                <TouchableOpacity
                  onPress={handleCopyAccount}
                  className={`px-3.5 py-2.5 rounded-xl border ${
                    copied
                      ? "bg-emerald-500/20 border-emerald-400/40"
                      : "bg-emerald-500/10 border-emerald-500/30"
                  }`}
                  activeOpacity={0.8}
                >
                  <Text className="text-emerald-400 text-xs font-extrabold">
                    {copied ? "Copied" : "Copy"}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </>
        )}
      </ScrollView>

      {/* METHOD PICKER MODAL */}
      <Modal
        visible={methodModal}
        animationType="slide"
        transparent
        onRequestClose={() => setMethodModal(false)}
      >
        <View className="flex-1 bg-[#030712CC] justify-end">
          <View
            className="bg-[#090E18] rounded-t-[32px] border-t border-slate-800 p-5"
            style={{ paddingBottom: Math.max(insets.bottom + 10, 20) }}
          >
            <View className="w-12 h-1.5 rounded-full bg-slate-700 self-center mb-4" />

            <Text className="text-white text-lg font-black mb-1">
              Choose Top-Up Method
            </Text>
            <Text className="text-slate-400 text-xs mb-4 leading-4">
              Saved to your wallet for faster top-ups. Tap Change anytime to switch.
            </Text>

            {METHOD_OPTIONS.map((opt) => {
              const active = selectedMethod === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  onPress={() => savePreferredMethod(opt.key)}
                  className={`p-4 rounded-2xl border mb-3 flex-row items-center gap-3.5 bg-[#101A2B] ${
                    active ? "border-[#E11D48]" : "border-slate-800"
                  }`}
                  activeOpacity={0.85}
                >
                  <View className="w-11 h-11 rounded-2xl bg-[#080D16] border border-slate-800 items-center justify-center">
                    <Ionicons name={opt.icon} size={22} color={opt.accent} />
                  </View>
                  <View className="flex-1">
                    <Text className="text-white text-sm font-black">{opt.title}</Text>
                    <Text className="text-slate-400 text-xs mt-0.5">{opt.subtitle}</Text>
                  </View>
                  <Ionicons
                    name={active ? "checkmark-circle" : "chevron-forward"}
                    size={20}
                    color={active ? "#E11D48" : "#94A3B8"}
                  />
                </TouchableOpacity>
              );
            })}

            <TouchableOpacity
              onPress={() => setMethodModal(false)}
              className="bg-[#101A2B] border border-slate-800 py-3.5 rounded-2xl items-center mt-1"
            >
              <Text className="text-slate-400 font-bold text-xs">Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

{/* AMOUNT & PAYSTACK MODAL */}
      <Modal
        visible={topUpModal}
        animationType="slide"
        transparent
        onRequestClose={() => setTopUpModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          className="flex-1 bg-[#030712CC] justify-end"
        >
          <View
            className="bg-[#090E18] rounded-t-[32px] border-t border-slate-800 p-5"
            style={{ paddingBottom: Math.max(insets.bottom + 18, 24) }}
          >
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <View className="w-12 h-1.5 rounded-full bg-slate-700 self-center mb-4" />

              <View className="flex-row items-center justify-between mb-1">
                <Text className="text-white text-lg font-black">Fund Wallet</Text>
                <TouchableOpacity
                  onPress={handleChangeMethod}
                  className="bg-[#142238] border border-sky-500/30 px-3 py-1 rounded-xl"
                >
                  <Text className="text-sky-400 text-xs font-extrabold">Change</Text>
                </TouchableOpacity>
              </View>

              <Text className="text-slate-400 text-xs mb-4">
                Via {activeMethodMeta ? activeMethodMeta.title : "Paystack"} • Minimum ₦100
              </Text>

              <View className="bg-[#101A2B] border border-slate-800 rounded-2xl p-4 mb-4">
                <Text className="text-slate-400 text-[10px] font-bold uppercase mb-1">
                  Amount (₦)
                </Text>
                <TextInput
                  value={topUpAmount}
                  onChangeText={setTopUpAmount}
                  keyboardType="numeric"
                  className="text-white text-3xl font-black"
                  placeholder="2000"
                  placeholderTextColor="#64748B"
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
                        : "bg-[#101A2B] border-slate-800"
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
                  className="flex-1 bg-[#101A2B] border border-slate-800 py-3.5 rounded-2xl items-center"
                >
                  <Text className="text-slate-400 font-bold text-xs">Cancel</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handlePaystackTopUp}
                  disabled={isProcessingPaystack}
                  className="flex-1 bg-[#E11D48] py-3.5 rounded-2xl items-center"
                >
                  <Text className="text-white font-black text-xs">
                    {isProcessingPaystack ? "Starting..." : "Continue to Pay"}
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}