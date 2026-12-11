import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  Image,
  Alert,
  ActivityIndicator,
  RefreshControl,
} from "react-native";

import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ImagePicker from "expo-image-picker";
import { getActiveCurrency } from "../utils/currency";
import api from "../api/client";

const PROFILE_CACHE_KEY = "coda_cached_user_profile";

interface ProfileScreenProps {
  onBack?: () => void;
  onEditProfile?: () => void;
  onAddresses?: () => void;
  onPaymentMethods?: () => void;
  onCurrency?: () => void;
  onNotifications?: () => void;
  onPrivacy?: () => void;
  onSwitchToRider?: () => void;
  onSupport?: () => void;
  onAbout?: () => void;
  onLogout?: () => void;
}

interface SettingRowProps {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  onPress?: () => void;
  trailing?: React.ReactNode;
  iconColor?: string;
  iconBg?: string;
  isLast?: boolean;
}

function SettingRow({
  icon,
  title,
  subtitle,
  onPress,
  trailing,
  iconColor = "#E11D48",
  iconBg = "rgba(225, 29, 72, 0.12)",
  isLast = false,
}: SettingRowProps) {
  return (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={onPress}
      style={{
        borderBottomWidth: isLast ? 0 : 1,
        borderBottomColor: "#1E293B",
      }}
      className="flex-row items-center px-4 py-3.5"
    >
      <View
        style={{ backgroundColor: iconBg }}
        className="h-11 w-11 items-center justify-center rounded-xl"
      >
        <Ionicons name={icon} size={21} color={iconColor} />
      </View>

      <View className="ml-3.5 flex-1 pr-2">
        <Text className="text-[14px] font-bold text-white">{title}</Text>
        <Text className="mt-0.5 text-xs text-slate-400" numberOfLines={1}>
          {subtitle}
        </Text>
      </View>

      {trailing ?? <Ionicons name="chevron-forward" size={18} color="#475569" />}
    </TouchableOpacity>
  );
}

export default function ProfileScreen({
  onBack,
  onAddresses,
  onPaymentMethods,
  onCurrency,
  onNotifications,
  onPrivacy,
  onSwitchToRider,
  onSupport,
  onAbout,
  onLogout,
}: ProfileScreenProps) {
  const insets = useSafeAreaInsets();
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [currentCurrency, setCurrentCurrency] = useState(getActiveCurrency());

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [fullName, setFullName] = useState("CodaExpress User");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [email, setEmail] = useState("");
  const [avatarUri, setAvatarUri] = useState<string | undefined>(undefined);
  const [isVerified, setIsVerified] = useState(false);
  const [riderStatus, setRiderStatus] = useState<string | null>(null);

  // const resolveImageUrl = useCallback(
  //   (rawUrl?: string | null, bustCache = false) => {
  //     if (!rawUrl || typeof rawUrl !== "string") return undefined;
  //     const trimmed = rawUrl.trim();
  //     if (!trimmed) return undefined;

  //     if (
  //       trimmed.startsWith("file://") ||
  //       trimmed.startsWith("content://")
  //     ) {
  //       return trimmed;
  //     }

  //     let fullUrl = trimmed;
  //     if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
  //       const base = (
  //         api.defaults.baseURL ||
  //         process.env.EXPO_PUBLIC_API_URL ||
  //         ""
  //       )
  //         .replace(/\/api\/?$/, "")
  //         .replace(/\/$/, "");
  //       const path = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  //       fullUrl = base ? `${base}${path}` : trimmed;
  //     }

  //     if (
  //       bustCache &&
  //       (fullUrl.startsWith("http://") || fullUrl.startsWith("https://"))
  //     ) {
  //       const sep = fullUrl.includes("?") ? "&" : "?";
  //       return `${fullUrl}${sep}v=${Date.now()}`;
  //     }

  //     return fullUrl;
  //   },
  //   []
  // );

  const [photoVersion, setPhotoVersion] = useState<number>(Date.now());

const resolveImageUrl = useCallback(
  (rawUrl?: string | null, version = photoVersion) => {
    if (!rawUrl || typeof rawUrl !== "string") return undefined;
    const trimmed = rawUrl.trim();
    if (!trimmed) return undefined;

    if (
      trimmed.startsWith("file://") ||
      trimmed.startsWith("content://")
    ) {
      return trimmed;
    }

    let fullUrl = trimmed;
    if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
      const base = (
        api.defaults.baseURL ||
        process.env.EXPO_PUBLIC_API_URL ||
        ""
      )
        .replace(/\/api\/?$/, "")
        .replace(/\/$/, "");
      const path = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
      fullUrl = base ? `${base}${path}` : trimmed;
    }

    if (fullUrl.startsWith("http://") || fullUrl.startsWith("https://")) {
      const sep = fullUrl.includes("?") ? "&" : "?";
      return `${fullUrl}${sep}v=${version}`;
    }

    return fullUrl;
  },
  [photoVersion]
);


  const applyUserData = useCallback(
    (
      rawResponse: any,
      options?: { fallbackLocalUri?: string; bustCache?: boolean }
    ) => {
      if (!rawResponse && !options?.fallbackLocalUri) return;
      const userData = rawResponse?.user
        ? { ...rawResponse, ...rawResponse.user }
        : rawResponse || {};
      const cp = userData.customer_profile || {};
      const rp = userData.rider_profile || {};

      const fName = (
        userData.first_name ||
        cp.first_name ||
        rp.first_name ||
        ""
      ).trim();
      const lName = (
        userData.last_name ||
        cp.last_name ||
        rp.last_name ||
        ""
      ).trim();
      const rawFull = (
        userData.full_name ||
        cp.full_name ||
        rp.full_name ||
        ""
      ).trim();

      const combinedName =
        fName || lName
          ? `${fName} ${lName}`.trim()
          : rawFull || userData.username || "CodaExpress User";

      if (combinedName) setFullName(combinedName);
      setPhoneNumber(
        userData.phone_number ||
          userData.phone ||
          cp.phone_number ||
          rp.phone_number ||
          ""
      );
      setEmail(userData.email || cp.email || "");

      const rawPic =
        cp.profile_picture ||
        cp.avatar ||
        cp.photo ||
        userData.profile_picture ||
        userData.avatar ||
        userData.photo ||
        userData.picture ||
        userData.image ||
        rp.profile_picture ||
        rp.avatar ||
        rp.passport_photo ||
        undefined;

      const resolvedPic =
        resolveImageUrl(rawPic, options?.bustCache) || options?.fallbackLocalUri;
      if (resolvedPic) {
        setAvatarUri(resolvedPic);
      }

      setIsVerified(
        Boolean(
          userData.is_phone_verified ||
            userData.is_verified ||
            cp.is_verified ||
            rp.is_approved
        )
      );

      if (userData.rider_profile) {
        const status = String(
          rp.verification_status || (rp.is_approved ? "APPROVED" : "INCOMPLETE")
        ).toUpperCase();
        setRiderStatus(status);
      } else {
        setRiderStatus(null);
      }
    },
    [resolveImageUrl]
  );

  const fetchUserProfile = useCallback(async () => {
    try {
      const cached = await AsyncStorage.getItem(PROFILE_CACHE_KEY);
      if (cached) {
        applyUserData(JSON.parse(cached));
      }

      const response = await api.get("auth/users/me/", { timeout: 10000 });
      console.log("GET auth/users/me/:", JSON.stringify(response.data));
      const userData = response.data || {};
      applyUserData(userData);
      await AsyncStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(userData));
    } catch (err: any) {
      console.log(
        "Fetch user profile error:",
        err?.response?.status,
        JSON.stringify(err?.response?.data || err?.message)
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [applyUserData]);

  useEffect(() => {
    setCurrentCurrency(getActiveCurrency());
    fetchUserProfile();
  }, [fetchUserProfile]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchUserProfile();
  };

  const handleSwitchToRiderPress = async () => {
    try {
      const res = await api.get("auth/users/me/", { timeout: 8000 });
      const rp = res.data?.rider_profile || {};
      const status = String(
        rp.verification_status ||
          (rp.is_approved ? "APPROVED" : riderStatus || "INCOMPLETE")
      ).toUpperCase();
      setRiderStatus(status);

      if (status === "APPROVED" || rp.is_approved) {
        onSwitchToRider?.();
        return;
      }

      if (status === "UNDER_REVIEW") {
        Alert.alert(
          "Application Under Review",
          "Your rider documents are currently being reviewed by our team. You can check your review status now.",
          [
            { text: "Stay Here", style: "cancel" },
            { text: "View Status", onPress: () => onSwitchToRider?.() },
          ]
        );
        return;
      }

      Alert.alert(
        "Rider Verification Required",
        "To accept deliveries and earn money on CodaExpress, please complete your rider registration form (Vehicle details, NIN & Phone verification).",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Fill Required Form", onPress: () => onSwitchToRider?.() },
        ]
      );
    } catch {
      onSwitchToRider?.();
    }
  };

  const handlePickImage = async () => {
    try {
      const permissionResult =
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permissionResult.granted) {
        Alert.alert(
          "Permission Denied",
          "Gallery / media permission is required to change your profile picture."
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.75,
      });

      if (result.canceled || !result.assets?.length) {
        return;
      }

      const selectedUri = result.assets[0].uri;
      setAvatarUri(selectedUri);
      setUploadingPhoto(true);

      const filename = selectedUri.split("/").pop() || "avatar.jpg";
      const match = /\.(\w+)$/.exec(filename);
      const ext = match ? match[1].toLowerCase() : "jpg";
      const mimeType =
        ext === "png"
          ? "image/png"
          : ext === "webp"
          ? "image/webp"
          : "image/jpeg";

      const formData = new FormData();
      formData.append("profile_picture", {
        uri: selectedUri,
        name: filename.includes(".") ? filename : `${filename}.${ext}`,
        type: mimeType,
      } as any);

      const response = await api.patch("auth/users/me/", formData, {
        headers: {
          Accept: "application/json",
          "Content-Type": "multipart/form-data",
        },
        transformRequest: (data) => data,
        timeout: 20000,
      });

      console.log("PATCH photo response:", JSON.stringify(response.data));
      const updatedData = response.data || {};
      applyUserData(updatedData, {
        fallbackLocalUri: selectedUri,
        bustCache: true,
      });

      const cachePayload = {
        ...updatedData,
        profile_picture:
          updatedData.profile_picture ||
          updatedData.customer_profile?.profile_picture ||
          selectedUri,
      };
      await AsyncStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(cachePayload));
      Alert.alert("Updated", "Profile picture saved.");
    } catch (error: any) {
      const status = error?.response?.status;
      const serverErr = error?.response?.data;
      console.log(
        "Profile photo PATCH failed:",
        status,
        serverErr || error?.message
      );

      Alert.alert(
        "Could Not Update Photo",
        serverErr
          ? typeof serverErr === "string"
            ? serverErr
            : JSON.stringify(serverErr)
          : error?.message || "Network or server error while uploading image."
      );
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleLogout = () => {
    Alert.alert("Log Out", "Are you sure you want to log out of CodaExpress?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Log Out",
        style: "destructive",
        onPress: async () => {
          try {
            await AsyncStorage.multiRemove([
              "access_token",
              "refresh_token",
              PROFILE_CACHE_KEY,
            ]);
          } catch (err) {
            console.log("Failed to clear tokens on logout:", err);
          }

          setFullName("CodaExpress User");
          setPhoneNumber("");
          setEmail("");
          setAvatarUri(undefined);
          setIsVerified(false);
          setRiderStatus(null);

          onLogout?.();
        },
      },
    ]);
  };

  const getCurrencySubtitle = () => {
    switch (currentCurrency) {
      case "USD":
        return "USD ($) • Global";
      case "GBP":
        return "GBP (£) • United Kingdom";
      case "EUR":
        return "EUR (€) • Eurozone";
      default:
        return "NGN (₦) • Lagos, Nigeria";
    }
  };

  const getCurrencyFlag = () => {
    switch (currentCurrency) {
      case "USD":
        return "🇺🇸";
      case "GBP":
        return "🇬🇧";
      case "EUR":
        return "🇪🇺";
      default:
        return "🇳🇬";
    }
  };

  return (
    <View className="flex-1 bg-[#06090F]">
      <StatusBar barStyle="light-content" backgroundColor="#090D16" />

      {/* Top Navigation Header */}
      <View
        style={{ paddingTop: Math.max(insets.top, 12) + 6 }}
        className="border-b border-slate-800/80 bg-[#090D16] px-5 pb-3.5"
      >
        <View className="flex-row items-center justify-between">
          <TouchableOpacity
            onPress={onBack}
            activeOpacity={0.75}
            className="h-10 w-10 items-center justify-center rounded-full border border-slate-800 bg-slate-900/90"
          >
            <Ionicons name="arrow-back" size={19} color="#FFFFFF" />
          </TouchableOpacity>

          <View className="items-center">
            <Text className="text-[17px] font-black tracking-tight text-white">
              Coda<Text className="text-[#E11D48]">Express</Text>
            </Text>
            <Text className="text-[10px] font-semibold uppercase tracking-widest text-slate-500">
              Customer Profile
            </Text>
          </View>

          <TouchableOpacity
            onPress={
              onNotifications ||
              (() => Alert.alert("Notifications", "No new alerts."))
            }
            activeOpacity={0.75}
            className="relative h-10 w-10 items-center justify-center rounded-full border border-slate-800 bg-slate-900/90"
          >
            <Ionicons name="notifications-outline" size={19} color="#FFFFFF" />
            <View className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-[#E11D48]" />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 24) + 24,
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#E11D48"
          />
        }
      >
        <View className="px-5 pt-5">
          {/* Hero Profile Card (Read-Only Verified Identity + Photo Upload) */}
          {loading ? (
            <View className="mb-6 h-36 items-center justify-center rounded-3xl border border-slate-800 bg-[#0F172A]">
              <ActivityIndicator size="small" color="#E11D48" />
              <Text className="mt-2.5 text-xs font-medium text-slate-400">
                Loading your profile...
              </Text>
            </View>
          ) : (
            <View className="mb-6 overflow-hidden rounded-3xl border border-slate-800 bg-[#0F172A]">
              <View className="h-1.5 w-full bg-[#E11D48]" />

              <View className="p-5">
                <View className="flex-row items-center">
                  {/* Avatar with Camera Trigger */}
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={handlePickImage}
                    disabled={uploadingPhoto}
                    className="relative"
                  >
                    <View className="h-20 w-20 items-center justify-center overflow-hidden rounded-full border-2 border-[#E11D48] bg-slate-900">
                      {uploadingPhoto ? (
                        <ActivityIndicator size="small" color="#E11D48" />
                      ) : avatarUri ? (
                        <Image
                          key={avatarUri}
                          source={{ uri: avatarUri }}
                          className="h-full w-full"
                          resizeMode="cover"
                          onError={() => setAvatarUri(undefined)}
                        />
                      ) : (
                        <Ionicons name="person" size={38} color="#94A3B8" />
                      )}
                    </View>

                    <View className="absolute bottom-0 right-0 h-7 w-7 items-center justify-center rounded-full border-2 border-[#0F172A] bg-[#E11D48]">
                      <Ionicons name="camera" size={13} color="#FFFFFF" />
                    </View>
                  </TouchableOpacity>

                  {/* User Identity Info */}
                  <View className="ml-4 flex-1">
                    <Text
                      className="text-lg font-black text-white"
                      numberOfLines={1}
                    >
                      {fullName}
                    </Text>

                    <View className="mt-1.5 flex-row flex-wrap items-center">
                      {isVerified ? (
                        <View className="mr-2 flex-row items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5">
                          <Ionicons
                            name="checkmark-circle"
                            size={12}
                            color="#34D399"
                          />
                          <Text className="ml-1 text-[10px] font-bold text-emerald-400">
                            Verified Account
                          </Text>
                        </View>
                      ) : (
                        <View className="mr-2 flex-row items-center rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5">
                          <Ionicons
                            name="shield-outline"
                            size={11}
                            color="#FBBF24"
                          />
                          <Text className="ml-1 text-[10px] font-bold text-amber-300">
                            Customer Account
                          </Text>
                        </View>
                      )}

                      {riderStatus ? (
                        <View className="flex-row items-center rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5">
                          <Ionicons name="bicycle" size={11} color="#38BDF8" />
                          <Text className="ml-1 text-[10px] font-bold text-sky-400">
                            Rider Linked
                          </Text>
                        </View>
                      ) : null}
                    </View>

                    <TouchableOpacity
                      onPress={handlePickImage}
                      disabled={uploadingPhoto}
                      activeOpacity={0.75}
                      className="mt-2 self-start"
                    >
                      <Text className="text-[11px] font-bold text-[#E11D48]">
                        {uploadingPhoto
                          ? "Uploading photo..."
                          : "Tap photo to update picture"}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Read-Only Contact Details Footer */}
                {phoneNumber || email ? (
                  <View className="mt-4 rounded-2xl border border-slate-800/90 bg-[#090D16] px-3.5 py-2.5">
                    {phoneNumber ? (
                      <View className="flex-row items-center py-1">
                        <Ionicons name="call-outline" size={14} color="#E11D48" />
                        <Text className="ml-2.5 text-xs font-medium text-slate-200">
                          {phoneNumber}
                        </Text>
                      </View>
                    ) : null}

                    {email ? (
                      <View className="flex-row items-center py-1">
                        <Ionicons name="mail-outline" size={14} color="#E11D48" />
                        <Text
                          numberOfLines={1}
                          className="ml-2.5 flex-1 text-xs font-medium text-slate-300"
                        >
                          {email}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>
            </View>
          )}

          {/* Switch to Rider Mode Feature Banner */}
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={handleSwitchToRiderPress}
            className="mb-6 flex-row items-center rounded-3xl border border-[#E11D48]/50 bg-[#140B14] p-4"
          >
            <View className="h-12 w-12 items-center justify-center rounded-2xl border border-[#E11D48]/40 bg-[#E11D48]/15">
              <MaterialCommunityIcons
                name="motorbike"
                size={26}
                color="#E11D48"
              />
            </View>

            <View className="ml-3.5 flex-1 pr-2">
              <Text className="text-[15px] font-black text-white">
                Switch to Rider Mode
              </Text>
              <Text className="mt-0.5 text-xs text-slate-300">
                Accept delivery runs and earn across Lagos
              </Text>
            </View>

            <View className="rounded-full bg-[#E11D48] px-3.5 py-2">
              <Text className="text-[11px] font-extrabold uppercase tracking-wider text-white">
                {riderStatus === "APPROVED" ? "Open" : "Switch"}
              </Text>
            </View>
          </TouchableOpacity>

          {/* ACCOUNT GROUP */}
          <Text className="mb-2 ml-1 text-[11px] font-extrabold uppercase tracking-widest text-slate-500">
            Account
          </Text>
          <View className="mb-6 overflow-hidden rounded-3xl border border-slate-800 bg-[#0F172A]">
            <SettingRow
              icon="location-outline"
              title="Saved Addresses"
              subtitle="Manage pickup and drop-off locations"
              onPress={onAddresses}
            />

            <SettingRow
              icon="card-outline"
              title="Payment Methods"
              subtitle="Direct rider transfer & dispatch settings"
              onPress={onPaymentMethods}
              iconColor="#38BDF8"
              iconBg="rgba(56, 189, 248, 0.12)"
              trailing={
                <View className="flex-row items-center">
                  <View className="mr-2 rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5">
                    <Text className="text-[10px] font-extrabold tracking-widest text-sky-400">
                      DIRECT
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color="#475569" />
                </View>
              }
            />

            <SettingRow
              icon="cash-outline"
              title="Currency & Region"
              subtitle={getCurrencySubtitle()}
              onPress={onCurrency}
              iconColor="#34D399"
              iconBg="rgba(52, 211, 153, 0.12)"
              isLast
              trailing={
                <View className="flex-row items-center">
                  <Text className="mr-2 text-base">{getCurrencyFlag()}</Text>
                  <Ionicons name="chevron-forward" size={18} color="#475569" />
                </View>
              }
            />
          </View>

          {/* PREFERENCES GROUP */}
          <Text className="mb-2 ml-1 text-[11px] font-extrabold uppercase tracking-widest text-slate-500">
            Preferences
          </Text>
          <View className="mb-6 overflow-hidden rounded-3xl border border-slate-800 bg-[#0F172A]">
            <View
              style={{ borderBottomWidth: 1, borderBottomColor: "#1E293B" }}
              className="flex-row items-center px-4 py-3.5"
            >
              <View
                style={{ backgroundColor: "rgba(251, 191, 36, 0.12)" }}
                className="h-11 w-11 items-center justify-center rounded-xl"
              >
                <Ionicons name="sunny-outline" size={21} color="#FBBF24" />
              </View>

              <View className="ml-3.5 flex-1">
                <Text className="text-[14px] font-bold text-white">
                  Appearance
                </Text>
                <Text className="mt-0.5 text-xs text-slate-400">
                  Choose app theme
                </Text>
              </View>

              <View className="flex-row rounded-full border border-slate-800 bg-[#090D16] p-1">
                <TouchableOpacity
                  onPress={() => setTheme("dark")}
                  style={{
                    borderRadius: 9999,
                    paddingHorizontal: 11,
                    paddingVertical: 5,
                    backgroundColor:
                      theme === "dark" ? "#E11D48" : "transparent",
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: "700",
                      color: theme === "dark" ? "#FFFFFF" : "#94A3B8",
                    }}
                  >
                    Dark
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setTheme("light")}
                  style={{
                    borderRadius: 9999,
                    paddingHorizontal: 11,
                    paddingVertical: 5,
                    backgroundColor:
                      theme === "light" ? "#E11D48" : "transparent",
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: "700",
                      color: theme === "light" ? "#FFFFFF" : "#94A3B8",
                    }}
                  >
                    Light
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            <SettingRow
              icon="notifications-outline"
              title="Notifications"
              subtitle="Manage tracking alerts and updates"
              onPress={onNotifications}
              iconColor="#A78BFA"
              iconBg="rgba(167, 139, 250, 0.12)"
            />

            <SettingRow
              icon="shield-checkmark-outline"
              title="Privacy & Security"
              subtitle="Control your account data and security"
              onPress={onPrivacy}
              iconColor="#2DD4BF"
              iconBg="rgba(45, 212, 191, 0.12)"
              isLast
            />
          </View>

          {/* SUPPORT GROUP */}
          <Text className="mb-2 ml-1 text-[11px] font-extrabold uppercase tracking-widest text-slate-500">
            Support
          </Text>
          <View className="mb-6 overflow-hidden rounded-3xl border border-slate-800 bg-[#0F172A]">
            <SettingRow
              icon="headset-outline"
              title="Support & Help"
              subtitle="Get help or contact dispatch support"
              onPress={onSupport}
              iconColor="#FB923C"
              iconBg="rgba(251, 146, 60, 0.12)"
            />

            <SettingRow
              icon="information-circle-outline"
              title="About CodaExpress"
              subtitle="App version, terms and policies"
              onPress={onAbout}
              iconColor="#94A3B8"
              iconBg="rgba(148, 163, 184, 0.12)"
              isLast
              trailing={
                <View className="flex-row items-center">
                  <Text className="mr-2 text-xs font-semibold text-slate-400">
                    v2.8.0
                  </Text>
                  <Ionicons name="chevron-forward" size={18} color="#475569" />
                </View>
              }
            />
          </View>

          {/* Log Out Button */}
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={handleLogout}
            className="mb-4 h-14 flex-row items-center justify-center rounded-2xl border border-rose-900/60 bg-rose-950/35"
          >
            <Ionicons name="log-out-outline" size={20} color="#FB7185" />
            <Text className="ml-2 text-sm font-extrabold text-rose-400">
              Log Out of CodaExpress
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
}
