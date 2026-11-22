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
import AsyncStorage from "@react-native-async-storage/async-storage"
import * as ImagePicker from "expo-image-picker";
import { getActiveCurrency } from "../utils/currency";
import api from "../api/client";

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
}

function SettingRow({
  icon,
  title,
  subtitle,
  onPress,
  trailing,
  iconColor = "#E11D48",
}: SettingRowProps) {
  return (
    <TouchableOpacity
      activeOpacity={0.75}
      onPress={onPress}
      className="min-h-[76px] flex-row items-center rounded-2xl border border-slate-800 bg-[#111B2A] px-4 py-3"
    >
      <View className="h-12 w-12 items-center justify-center rounded-xl bg-slate-900 border border-slate-800">
        <Ionicons name={icon} size={24} color={iconColor} />
      </View>

      <View className="ml-4 flex-1">
        <Text className="text-[15px] font-bold text-white">
          {title}
        </Text>
        <Text className="mt-0.5 text-xs text-slate-400">
          {subtitle}
        </Text>
      </View>

      {trailing || (
        <Ionicons name="chevron-forward" size={20} color="#64748B" />
      )}
    </TouchableOpacity>
  );
}

export default function ProfileScreen({
  onBack,
  onEditProfile,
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

  // User profile states fetched live from Django
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fullName, setFullName] = useState("CodaExpress User");
  const [phoneNumber, setPhoneNumber] = useState("+234 813 000 0000");
  const [email, setEmail] = useState("user@innocoda.com.ng");
  const [avatarUri, setAvatarUri] = useState<string | undefined>(undefined);
  const [isVerified, setIsVerified] = useState(false);

  // Fetch real profile data from Django backend
  const fetchUserProfile = async () => {
    try {
      const response = await api.get("/auth/users/me/");
      const userData = response.data;

      const fName = userData.first_name || "";
      const lName = userData.last_name || "";
      const combinedName = fName || lName ? `${fName} ${lName}`.trim() : (userData.username || "CodaExpress User");

      setFullName(combinedName);
      setPhoneNumber(userData.phone_number || userData.phone || "+234 813 000 0000");
      setEmail(userData.email || "user@innocoda.com.ng");
      
      if (userData.avatar || userData.profile_picture) {
        setAvatarUri(userData.avatar || userData.profile_picture);
      }
      setIsVerified(userData.is_verified || true);
    } catch (err) {
      console.log("Fetch user profile error:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    setCurrentCurrency(getActiveCurrency());
    fetchUserProfile();
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    fetchUserProfile();
  };

  // Smart Rider Switch Verification Handler
  const handleSwitchToRiderPress = async () => {
    try {
      const response = await api.get("/riders/profile/").catch(() => null);
      const riderProfile = response?.data;

      if (!riderProfile || !riderProfile.is_approved) {
        Alert.alert(
          "Rider Verification Required",
          "To accept deliveries and earn money on CodaExpress, please complete your rider registration form (Vehicle details, NIN & Phone verification).",
          [
            { text: "Cancel", style: "cancel" },
            { 
              text: "Fill Required Form", 
              onPress: () => {
                if (onSwitchToRider) onSwitchToRider(); 
              } 
            }
          ]
        );
      } else {
        Alert.alert("Welcome Back!", "Switching to your Rider Dashboard...");
        if (onSwitchToRider) onSwitchToRider();
      }
    } catch (err) {
      Alert.alert(
        "Become a CodaExpress Rider",
        "You need to fill out our quick rider registration form before you can accept delivery tasks.",
        [
          { text: "Later", style: "cancel" },
          { 
            text: "Start Registration", 
            onPress: () => {
              if (onSwitchToRider) onSwitchToRider();
            } 
          }
        ]
      );
    }
  };

  // Function to pick image from gallery and sync with Django backend
  const handlePickImage = async () => {
    try {
      const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permissionResult.granted) {
        Alert.alert("Permission Denied", "Camera roll permission is required to change your profile picture.");
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const selectedUri = result.assets[0].uri;
        setAvatarUri(selectedUri);

        // Prepare multipart form data to sync avatar with Django
        const formData = new FormData();
        const filename = selectedUri.split('/').pop() || 'avatar.jpg';
        const match = /\.(\w+)$/.exec(filename);
        const type = match ? `image/${match[1]}` : `image/jpeg`;

        formData.append("avatar", {
          uri: selectedUri,
          name: filename,
          type,
        } as any);

        await api.patch("/auth/users/me/", formData, {
          headers: {
            "Content-Type": "multipart/form-data",
          },
        });

        Alert.alert("Success", "Profile picture updated successfully!");
      }
    } catch (error) {
      console.log("Image upload error:", error);
      Alert.alert("Error", "Profile picture updated locally, but server sync failed.");
    }
  };

  // const handleLogout = () => {
  //   if (onLogout) {
  //     onLogout();
  //     return;
  //   }

  //   Alert.alert("Log Out", "Are you sure you want to log out?", [
  //     { text: "Cancel", style: "cancel" },
  //     { text: "Log Out", style: "destructive" },
  //   ]);
  // };

  const handleLogout = () => {
  Alert.alert("Log Out", "Are you sure you want to log out of CodaExpress?", [
    { text: "Cancel", style: "cancel" },
    {
      text: "Log Out",
      style: "destructive",
      onPress: async () => {
        try {
          await AsyncStorage.multiRemove(["access_token", "refresh_token"]);
        } catch (err) {
          console.log("Failed to clear tokens on logout:", err);
        }

        setFullName("CodaExpress User");
        setPhoneNumber("");
        setEmail("");
        setAvatarUri(undefined);
        setIsVerified(false);

        if (onLogout) {
          onLogout();
        }
      },
    },
  ]);
};

  const getCurrencySubtitle = () => {
    switch (currentCurrency) {
      case "USD":
        return "USD $ • Global USD";
      case "GBP":
        return "GBP £ • United Kingdom";
      case "EUR":
        return "EUR € • Eurozone";
      default:
        return "NGN ₦ • Lagos, Nigeria";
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
      <StatusBar barStyle="light-content" backgroundColor="#06090F" />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 24) + 20,
        }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#E11D48" />
        }
      >
        {/* Header */}
        <View className="border-b border-slate-800 bg-[#090D16] px-5 pb-4">
          <View
            className="flex-row items-center justify-between"
            style={{ paddingTop: Math.max(insets.top, 12) + 8 }}
          >
            <TouchableOpacity
              onPress={onBack}
              activeOpacity={0.7}
              className="h-11 w-11 items-center justify-center rounded-full bg-slate-900 border border-slate-800"
            >
              <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
            </TouchableOpacity>

            <View className="flex-row items-center justify-center">
              <Text className="text-lg font-black tracking-tight text-white">
                Coda<Text className="text-[#E11D48]">Express</Text>
              </Text>
            </View>

            <TouchableOpacity
              activeOpacity={0.7}
              className="relative h-11 w-11 items-center justify-center rounded-full bg-slate-900 border border-slate-800"
            >
              <Ionicons name="notifications-outline" size={20} color="#FFFFFF" />
              <View className="absolute right-2 top-2 h-4 w-4 items-center justify-center rounded-full bg-[#E11D48]">
                <Text className="text-[10px] font-bold text-white">3</Text>
              </View>
            </TouchableOpacity>
          </View>
        </View>

        <View className="px-5 pt-5">
          {/* Page title */}
          <View className="mb-5">
            <Text className="text-2xl font-black text-white">Settings</Text>
            <Text className="mt-1 text-xs text-slate-400">
              Manage your delivery profile and preferences
            </Text>
          </View>

          {/* Profile Card */}
          {loading ? (
            <View className="h-28 items-center justify-center rounded-2xl bg-[#111B2A] border border-slate-800 mb-5">
              <ActivityIndicator size="small" color="#E11D48" />
              <Text className="text-xs text-slate-400 mt-2">Loading profile...</Text>
            </View>
          ) : (
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={handlePickImage}
              className="mb-5 flex-row items-center rounded-2xl border border-slate-800 bg-[#111B2A] p-4 shadow-xl"
            >
              <View className="relative">
                <View className="h-20 w-20 items-center justify-center overflow-hidden rounded-full border-2 border-[#E11D48] bg-slate-900">
                  {avatarUri ? (
                    <Image
                      source={{ uri: avatarUri }}
                      className="h-full w-full"
                      resizeMode="cover"
                    />
                  ) : (
                    <Ionicons name="person" size={40} color="#94A3B8" />
                  )}
                </View>

                <View className="absolute bottom-0 right-0 h-7 w-7 items-center justify-center rounded-full border-2 border-[#111B2A] bg-[#E11D48]">
                  <Ionicons name="camera-outline" size={14} color="#FFFFFF" />
                </View>
              </View>

              <View className="ml-4 flex-1">
                <View className="mb-1.5 flex-row flex-wrap items-center">
                  <Text className="mr-2 text-base font-black text-white" numberOfLines={1}>
                    {fullName}
                  </Text>

                  {isVerified && (
                    <View className="flex-row items-center rounded-full bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5">
                      <Ionicons name="checkmark-circle" size={12} color="#34D399" />
                      <Text className="ml-1 text-[10px] font-bold text-emerald-400">
                        Verified
                      </Text>
                    </View>
                  )}
                </View>

                <View className="mb-1 flex-row items-center">
                  <Ionicons name="call-outline" size={14} color="#94A3B8" />
                  <Text className="ml-2 text-xs text-slate-300">{phoneNumber}</Text>
                </View>

                <View className="flex-row items-center">
                  <Ionicons name="mail-outline" size={14} color="#94A3B8" />
                  <Text numberOfLines={1} className="ml-2 flex-1 text-xs text-slate-400">
                    {email}
                  </Text>
                </View>
              </View>

              <Ionicons name="create-outline" size={20} color="#64748B" />
            </TouchableOpacity>
          )}

          {/* Account settings */}
          <View className="mb-5">
            <SettingRow
              icon="location-outline"
              title="Saved Addresses"
              subtitle="Manage pickup and drop-off locations"
              onPress={onAddresses}
            />

            <View className="h-2" />

            <SettingRow
              icon="card-outline"
              title="Payment Methods"
              subtitle="Direct rider transfer & dispatch settings"
              onPress={onPaymentMethods}
              trailing={
                <View className="flex-row items-center">
                  <View className="mr-2 rounded-md bg-slate-900 border border-slate-800 px-2 py-1">
                    <Text className="text-[10px] font-extrabold tracking-widest text-slate-300">
                      DIRECT
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={20} color="#64748B" />
                </View>
              }
            />

            <View className="h-2" />

            <SettingRow
              icon="cash-outline"
              title="Currency & Region"
              subtitle={getCurrencySubtitle()}
              onPress={onCurrency}
              trailing={
                <View className="flex-row items-center">
                  <Text className="mr-2 text-base">{getCurrencyFlag()}</Text>
                  <Ionicons name="chevron-forward" size={20} color="#64748B" />
                </View>
              }
            />
          </View>

          {/* Appearance */}
          <View className="mb-5 min-h-[76px] flex-row items-center rounded-2xl border border-slate-800 bg-[#111B2A] px-4 py-3">
            <View className="h-12 w-12 items-center justify-center rounded-xl bg-slate-900 border border-slate-800">
              <Ionicons name="sunny-outline" size={24} color="#FBBF24" />
            </View>

            <View className="ml-4 flex-1">
              <Text className="text-[15px] font-bold text-white">Appearance</Text>
              <Text className="mt-0.5 text-xs text-slate-400">Choose your app theme</Text>
            </View>

            <View className="flex-row rounded-full border border-slate-800 bg-slate-900 p-1">
              <TouchableOpacity
                onPress={() => setTheme("dark")}
                className={`rounded-full px-3 py-1.5 ${theme === "dark" ? "bg-[#E11D48]" : ""}`}
              >
                <Text className={`text-[11px] font-bold ${theme === "dark" ? "text-white" : "text-slate-400"}`}>
                  Dark
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setTheme("light")}
                className={`rounded-full px-3 py-1.5 ${theme === "light" ? "bg-[#E11D48]" : ""}`}
              >
                <Text className={`text-[11px] font-bold ${theme === "light" ? "text-white" : "text-slate-400"}`}>
                  Light
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Preferences */}
          <View className="mb-5">
            <SettingRow
              icon="notifications-outline"
              title="Notifications"
              subtitle="Manage tracking alerts and updates"
              onPress={onNotifications}
            />

            <View className="h-2" />

            <SettingRow
              icon="shield-checkmark-outline"
              title="Privacy & Security"
              subtitle="Control your account data and security"
              onPress={onPrivacy}
            />
          </View>

          {/* Switch to rider */}
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={handleSwitchToRiderPress}
            className="mb-5 min-h-[80px] flex-row items-center rounded-2xl border border-[#E11D48]/40 bg-[#111B2A] px-4 py-3"
          >
            <View className="h-12 w-12 items-center justify-center rounded-xl bg-[#E11D48]/10 border border-[#E11D48]/30">
              <MaterialCommunityIcons name="motorbike" size={26} color="#E11D48" />
            </View>

            <View className="ml-4 flex-1">
              <Text className="text-[15px] font-extrabold text-white">
                Switch to Rider Mode
              </Text>
              <Text className="mt-0.5 text-xs text-slate-400">
                Accept delivery runs and earn money across Lagos
              </Text>
            </View>

            <View className="rounded-full border border-[#E11D48] bg-[#E11D48]/10 px-3 py-2">
              <Text className="text-xs font-bold text-[#E11D48]">Switch Now</Text>
            </View>
          </TouchableOpacity>

          {/* Support and about */}
          <View className="mb-5">
            <SettingRow
              icon="headset-outline"
              title="Support & Help"
              subtitle="Get help or contact dispatch support"
              onPress={onSupport}
            />

            <View className="h-2" />

            <SettingRow
              icon="information-circle-outline"
              title="About CodaExpress"
              subtitle="App version, terms and policies"
              onPress={onAbout}
              trailing={
                <View className="flex-row items-center">
                  <Text className="mr-3 text-xs font-medium text-slate-400">v2.8.0</Text>
                  <Ionicons name="chevron-forward" size={20} color="#64748B" />
                </View>
              }
            />
          </View>

          {/* Logout */}
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={handleLogout}
            className="mb-5 h-14 flex-row items-center justify-center rounded-2xl bg-rose-950/40 border border-rose-900/50"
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