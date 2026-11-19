import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
  Alert,
  Switch,
  RefreshControl,
  ActivityIndicator,
} from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import axiosInstance from "../api/client";

interface RiderProfileScreenProps {
  onBack?: () => void;
  onEditVehicle?: () => void;
  onKycDocuments?: () => void;
  onWallet?: () => void;
  onNotifications?: () => void;
  onSwitchToCustomer?: () => void;
  onSupport?: () => void;
  onLogout?: () => void;
  avatarUri?: string;
  fullName?: string;
  phoneNumber?: string;
  vehicleType?: string;
  plateNumber?: string;
  rating?: string;
  totalTrips?: number;
}

const VEHICLE_META: Record<
  string,
  { label: string; icon: "bicycle" | "motorbike" | "car" }
> = {
  BICYCLE: { label: "Bicycle Dispatch", icon: "bicycle" },
  MOTORCYCLE: { label: "Motorbike Dispatch", icon: "motorbike" },
  CAR: { label: "Car Dispatch", icon: "car" },
};

export default function RiderProfileScreen({
  onBack,
  onEditVehicle,
  onKycDocuments,
  onNotifications,
  onSwitchToCustomer,
  onLogout,
  avatarUri: propAvatarUri,
  fullName: propFullName,
  phoneNumber: propPhoneNumber,
  vehicleType: propVehicleType,
  plateNumber: propPlateNumber,
  rating: propRating = "5.0",
  totalTrips: propTotalTrips = 0,
}: RiderProfileScreenProps) {
  const insets = useSafeAreaInsets();
  const [autoAccept, setAutoAccept] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [profileState, setProfileState] = useState({
    fullName: propFullName || "Rider",
    phoneNumber: propPhoneNumber || "",
    avatarUri: propAvatarUri || "",
    rawVehicleType: "MOTORCYCLE",
    vehicleLabel: propVehicleType || "Motorbike Dispatch",
    plateNumber: propPlateNumber || "Not set",
    rating: propRating,
    totalTrips: propTotalTrips,
    verificationStatus: "INCOMPLETE",
    hasNin: false,
    hasLicenseOrCard: false,
    hasInsurance: false,
  });

  const loadRiderProfile = useCallback(async (isPullRefresh = false) => {
    if (isPullRefresh) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }

    try {
      const res = await axiosInstance.get("auth/users/me/");
      const user = res.data || {};
      const rp = user.rider_profile || {};

      const combinedName = `${user.first_name || ""} ${user.last_name || ""}`.trim();
      const vType = (rp.vehicle_type || "MOTORCYCLE").toUpperCase();
      const makeModel = [rp.vehicle_make, rp.vehicle_model].filter(Boolean).join(" ");
      const baseLabel = VEHICLE_META[vType]?.label || `${vType} Dispatch`;

      setProfileState({
        fullName: combinedName || user.username || propFullName || "Rider",
        phoneNumber: user.phone_number || propPhoneNumber || "",
        avatarUri: rp.live_selfie || user.avatar || propAvatarUri || "",
        rawVehicleType: vType,
        vehicleLabel: makeModel ? `${baseLabel} (${makeModel})` : baseLabel,
        plateNumber:
          rp.plate_number ||
          (vType === "BICYCLE" ? "No Plate (Bicycle)" : "Not set"),
        rating:
          rp.rating !== undefined && rp.rating !== null
            ? Number(rp.rating).toFixed(2)
            : propRating,
        totalTrips:
          typeof rp.completed_trips === "number"
            ? rp.completed_trips
            : typeof rp.total_trips === "number"
              ? rp.total_trips
              : propTotalTrips,
        verificationStatus: (rp.verification_status || "INCOMPLETE").toUpperCase(),
        hasNin: Boolean(rp.nin_number || rp.nin_id_card_image),
        hasLicenseOrCard: Boolean(rp.driver_license || rp.riders_card),
        hasInsurance: Boolean(rp.vehicle_insurance),
      });
    } catch (error) {
      console.log("Failed to refresh rider profile:", error);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [propAvatarUri, propFullName, propPhoneNumber, propPlateNumber, propRating, propTotalTrips, propVehicleType]);

  useEffect(() => {
    loadRiderProfile(false);
  }, [loadRiderProfile]);

  const handleLogout = () => {
    Alert.alert("Log Out", "Are you sure you want to log out of your rider account?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Log Out",
        style: "destructive",
        onPress: async () => {
          try {
            await AsyncStorage.multiRemove(["access_token", "refresh_token"]);
          } catch (e) {
            console.error("Error clearing tokens:", e);
          }
          onLogout?.();
        },
      },
    ]);
  };

  const isApproved = profileState.verificationStatus === "APPROVED";
  const vehicleIcon = VEHICLE_META[profileState.rawVehicleType]?.icon || "motorbike";

  const renderKycBadge = (verified: boolean, labelWhenTrue: string, labelWhenFalse: string) => {
    const active = isApproved || verified;
    return (
      <View className="flex-row items-center gap-1">
        <Ionicons
          name={active ? "checkmark-circle" : "time-outline"}
          size={16}
          color={active ? "#34D399" : "#FBBF24"}
        />
        <Text
          className={`text-[11px] font-extrabold ${
            active ? "text-emerald-400" : "text-amber-400"
          }`}
        >
          {active ? labelWhenTrue : labelWhenFalse}
        </Text>
      </View>
    );
  };

  return (
    <View className="flex-1 bg-[#06090F]" style={{ paddingTop: insets.top }}>
      {/* HEADER */}
      <View className="flex-row items-center justify-between px-5 py-4 bg-[#090D16] border-b border-slate-800">
        <TouchableOpacity
          onPress={onBack}
          className="w-10 h-10 rounded-2xl bg-[#111B2A] border border-slate-800 items-center justify-center"
          activeOpacity={0.8}
        >
          <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
        </TouchableOpacity>

        <Text className="text-white text-base font-black">Rider Profile</Text>

        <TouchableOpacity
          onPress={onNotifications}
          className="w-10 h-10 rounded-2xl bg-[#111B2A] border border-slate-800 items-center justify-center relative"
          activeOpacity={0.8}
        >
          <Ionicons name="notifications-outline" size={18} color="#FFFFFF" />
          <View className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[#E11D48]" />
        </TouchableOpacity>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => loadRiderProfile(true)}
            tintColor="#E11D48"
          />
        }
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 40 }}
      >
        {isLoading && !profileState.phoneNumber ? (
          <View className="py-12 items-center justify-center">
            <ActivityIndicator size="large" color="#E11D48" />
            <Text className="text-slate-400 text-xs font-semibold mt-3">
              Loading rider profile...
            </Text>
          </View>
        ) : (
          <>
            {/* PROFILE RIDER CARD */}
            <View className="bg-[#111B2A] border border-slate-800 rounded-3xl p-5 mb-5 shadow-2xl">
              <View className="flex-row items-center">
                <View className="relative">
                  <View className="h-20 w-20 items-center justify-center overflow-hidden rounded-full border-2 border-[#E11D48] bg-slate-900">
                    {profileState.avatarUri ? (
                      <Image
                        source={{ uri: profileState.avatarUri }}
                        className="h-full w-full"
                        resizeMode="cover"
                      />
                    ) : (
                      <Ionicons name="person" size={40} color="#94A3B8" />
                    )}
                  </View>
                  {isApproved && (
                    <View className="absolute bottom-0 right-0 h-7 w-7 items-center justify-center rounded-full border-2 border-[#111B2A] bg-emerald-500">
                      <Ionicons name="checkmark-sharp" size={14} color="#000000" />
                    </View>
                  )}
                </View>

                <View className="ml-4 flex-1">
                  <View className="flex-row items-center gap-2 mb-1 flex-wrap">
                    <Text className="text-white text-lg font-black">{profileState.fullName}</Text>
                    <View
                      className={`px-2 py-0.5 rounded-full border ${
                        isApproved
                          ? "bg-emerald-500/10 border-emerald-500/30"
                          : "bg-amber-500/10 border-amber-500/30"
                      }`}
                    >
                      <Text
                        className={`text-[10px] font-extrabold uppercase ${
                          isApproved ? "text-emerald-400" : "text-amber-400"
                        }`}
                      >
                        {isApproved ? "Verified" : profileState.verificationStatus}
                      </Text>
                    </View>
                  </View>

                  {profileState.phoneNumber ? (
                    <Text className="text-slate-400 text-xs mb-1.5">{profileState.phoneNumber}</Text>
                  ) : null}

                  <View className="flex-row items-center gap-3">
                    <View className="flex-row items-center gap-1">
                      <Ionicons name="star" size={14} color="#FBBF24" />
                      <Text className="text-amber-400 text-xs font-black">{profileState.rating}</Text>
                    </View>
                    <Text className="text-slate-600 text-xs">•</Text>
                    <Text className="text-slate-300 text-xs font-bold">
                      {profileState.totalTrips} Completed Runs
                    </Text>
                  </View>
                </View>
              </View>
            </View>

            {/* VEHICLE & DISPATCH DETAILS */}
            <View className="bg-[#111B2A] border border-slate-800 rounded-3xl p-5 mb-5">
              <View className="flex-row items-center justify-between mb-4">
                <Text className="text-white text-xs font-black uppercase tracking-wider">
                  Vehicle Setup
                </Text>
                <TouchableOpacity onPress={onEditVehicle}>
                  <Text className="text-[#E11D48] text-xs font-extrabold">Edit</Text>
                </TouchableOpacity>
              </View>

              <View className="flex-row items-center gap-3 bg-[#090D16] border border-slate-800 p-3.5 rounded-2xl mb-3">
                <View className="w-10 h-10 rounded-xl bg-[#E11D48]/10 border border-[#E11D48]/30 items-center justify-center">
                  <MaterialCommunityIcons name={vehicleIcon} size={22} color="#E11D48" />
                </View>
                <View className="flex-1">
                  <Text className="text-slate-400 text-[10px] font-bold uppercase">
                    Dispatch Type
                  </Text>
                  <Text className="text-white text-xs font-extrabold">
                    {profileState.vehicleLabel}
                  </Text>
                </View>
              </View>

              <View className="flex-row items-center gap-3 bg-[#090D16] border border-slate-800 p-3.5 rounded-2xl">
                <View className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 items-center justify-center">
                  <Ionicons name="card-outline" size={20} color="#38BDF8" />
                </View>
                <View className="flex-1">
                  <Text className="text-slate-400 text-[10px] font-bold uppercase">
                    Plate Number
                  </Text>
                  <Text className="text-white text-xs font-extrabold tracking-wider">
                    {profileState.plateNumber}
                  </Text>
                </View>
              </View>
            </View>

            {/* KYC & VERIFICATION STATUS */}
            <View className="bg-[#111B2A] border border-slate-800 rounded-3xl p-5 mb-5">
              <View className="flex-row items-center justify-between mb-3">
                <Text className="text-white text-xs font-black uppercase tracking-wider">
                  KYC Verification Documents
                </Text>
                <TouchableOpacity onPress={onKycDocuments}>
                  <Text className="text-slate-400 text-xs font-bold">Manage</Text>
                </TouchableOpacity>
              </View>

              <View className="flex-row items-center justify-between py-2.5 border-b border-slate-800/80">
                <View className="flex-row items-center gap-2.5">
                  <Ionicons name="id-card-outline" size={18} color="#94A3B8" />
                  <Text className="text-slate-200 text-xs font-bold">NIN Verification</Text>
                </View>
                {renderKycBadge(profileState.hasNin, "Approved", "Pending")}
              </View>

              <View className="flex-row items-center justify-between py-2.5 border-b border-slate-800/80">
                <View className="flex-row items-center gap-2.5">
                  <Ionicons name="ribbon-outline" size={18} color="#94A3B8" />
                  <Text className="text-slate-200 text-xs font-bold">Rider License / ID</Text>
                </View>
                {renderKycBadge(profileState.hasLicenseOrCard, "Verified", "Pending")}
              </View>

              <View className="flex-row items-center justify-between py-2.5">
                <View className="flex-row items-center gap-2.5">
                  <Ionicons name="shield-checkmark-outline" size={18} color="#94A3B8" />
                  <Text className="text-slate-200 text-xs font-bold">Transit Insurance</Text>
                </View>
                {renderKycBadge(profileState.hasInsurance, "Active", "Pending")}
              </View>
            </View>

            {/* SETTINGS TOGGLE */}
            <View className="bg-[#111B2A] border border-slate-800 rounded-3xl p-5 mb-5 flex-row items-center justify-between">
              <View className="flex-row items-center gap-3 flex-1 mr-2">
                <View className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 items-center justify-center">
                  <Ionicons name="flash-outline" size={20} color="#FBBF24" />
                </View>
                <View className="flex-1">
                  <Text className="text-white text-xs font-extrabold">Auto-Accept Orders</Text>
                  <Text className="text-slate-400 text-[10px]">
                    Automatically accept high-priority trips nearby
                  </Text>
                </View>
              </View>
              <Switch
                value={autoAccept}
                onValueChange={setAutoAccept}
                trackColor={{ false: "#1E293B", true: "#E11D48" }}
                thumbColor={autoAccept ? "#FFFFFF" : "#94A3B8"}
              />
            </View>

            {/* SWITCH TO CUSTOMER MODE */}
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={onSwitchToCustomer}
              className="bg-[#111B2A] border border-[#E11D48]/40 p-4 rounded-2xl flex-row items-center justify-between mb-4 shadow-xl"
            >
              <View className="flex-row items-center gap-3">
                <View className="w-10 h-10 rounded-xl bg-[#E11D48]/10 border border-[#E11D48]/30 items-center justify-center">
                  <Ionicons name="swap-horizontal" size={20} color="#E11D48" />
                </View>
                <View>
                  <Text className="text-white text-xs font-black">Switch to Customer Mode</Text>
                  <Text className="text-slate-400 text-[10px]">
                    Book deliveries or send packages
                  </Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#64748B" />
            </TouchableOpacity>

            {/* LOGOUT BUTTON */}
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={handleLogout}
              className="h-14 flex-row items-center justify-center rounded-2xl bg-rose-950/40 border border-rose-900/50 mb-5"
            >
              <Ionicons name="log-out-outline" size={20} color="#FB7185" />
              <Text className="ml-2 text-xs font-extrabold text-rose-400">
                Log Out of Rider Account
              </Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>
    </View>
  );
}