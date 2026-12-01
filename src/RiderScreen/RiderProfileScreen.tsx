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
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ImagePicker from "expo-image-picker";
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

type VehicleKind = "BICYCLE" | "MOTORCYCLE" | "CAR";

type KycDocField =
  | "riders_card"
  | "driver_license"
  | "vehicle_insurance"
  | "road_worthiness"
  | "lasaa_permit"
  | "nipost_permit";

const VEHICLE_META: Record<
  VehicleKind,
  { label: string; shortLabel: string; icon: "bicycle" | "motorbike" | "car" }
> = {
  BICYCLE: { label: "Bicycle Dispatch", shortLabel: "Bicycle", icon: "bicycle" },
  MOTORCYCLE: { label: "Motorbike Dispatch", shortLabel: "Motorbike", icon: "motorbike" },
  CAR: { label: "Car Dispatch", shortLabel: "Car", icon: "car" },
};

function normalizeVehicleType(raw?: string): VehicleKind {
  const val = (raw || "").toUpperCase().trim();
  if (val === "BICYCLE" || val === "BIKE_PEDAL") return "BICYCLE";
  if (val === "CAR" || val === "SEDAN" || val === "VAN") return "CAR";
  return "MOTORCYCLE";
}

function maskNin(nin?: string): string {
  if (!nin) return "";
  const clean = String(nin).trim();
  if (clean.length <= 4) return clean;
  return `${"*".repeat(clean.length - 4)}${clean.slice(-4)}`;
}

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

  // Edit Vehicle Modal State
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [isSavingVehicle, setIsSavingVehicle] = useState(false);
  const [editForm, setEditForm] = useState({
    vehicle_type: "BICYCLE" as VehicleKind,
    plate_number: "",
    vehicle_make: "",
    vehicle_model: "",
    vehicle_year: "",
    vehicle_color: "",
    vehicle_photo_uri: "",
  });

  // KYC Documents Modal State
  const [kycModalVisible, setKycModalVisible] = useState(false);
  const [isSavingKyc, setIsSavingKyc] = useState(false);
  const [kycDrafts, setKycDrafts] = useState<Partial<Record<KycDocField, string>>>({});

  const initialVehicle = normalizeVehicleType(propVehicleType);

  const [profileState, setProfileState] = useState({
    fullName: propFullName || "Rider",
    phoneNumber: propPhoneNumber || "",
    avatarUri: propAvatarUri || "",
    vehiclePhotoUri: "",
    rawVehicleType: initialVehicle as VehicleKind,
    vehicleLabel: VEHICLE_META[initialVehicle].label,
    vehicleSpecs: "",
    vehicleMake: "",
    vehicleModel: "",
    vehicleYear: "",
    vehicleColor: "",
    plateNumber: propPlateNumber || "",
    rating: propRating,
    totalTrips: propTotalTrips,
    verificationStatus: "PENDING",
    adminNote: "",
    isApproved: false,
    maskedNin: "",
    hasNin: false,
    hasSelfie: false,
    ridersCardUri: "",
    driverLicenseUri: "",
    vehicleInsuranceUri: "",
    roadWorthinessUri: "",
    lasaaPermitUri: "",
    nipostPermitUri: "",
  });

  const loadRiderProfile = useCallback(
    async (isPullRefresh = false) => {
      if (isPullRefresh) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }

      try {
        const res = await axiosInstance.get("auth/users/me/");
        const user = res.data || {};
        const rp = user.rider_profile || user;

        const combinedName = `${user.first_name || ""} ${user.last_name || ""}`.trim();
        const vType = normalizeVehicleType(rp.vehicle_type || propVehicleType);
        const makeModel = [rp.vehicle_make, rp.vehicle_model].filter(Boolean).join(" ");
        const yearColor = [rp.vehicle_year, rp.vehicle_color].filter(Boolean).join(" • ");
        const specs = [makeModel, yearColor].filter(Boolean).join(" — ");

        const statusRaw = (
          rp.verification_status ||
          (rp.is_approved ? "APPROVED" : "PENDING")
        ).toUpperCase();

        setProfileState({
          fullName: combinedName || user.username || propFullName || "Rider",
          phoneNumber: user.phone_number || propPhoneNumber || "",
          avatarUri: rp.live_selfie || rp.rider_profile || user.avatar || propAvatarUri || "",
          vehiclePhotoUri: rp.vehicle_photo || "",
          rawVehicleType: vType,
          vehicleLabel: VEHICLE_META[vType].label,
          vehicleSpecs: specs,
          vehicleMake: rp.vehicle_make || "",
          vehicleModel: rp.vehicle_model || "",
          vehicleYear: rp.vehicle_year ? String(rp.vehicle_year) : "",
          vehicleColor: rp.vehicle_color || "",
          plateNumber: rp.plate_number || propPlateNumber || "",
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
          verificationStatus: statusRaw,
          adminNote: rp.admin_note || "",
          isApproved: Boolean(rp.is_approved || statusRaw === "APPROVED"),
          maskedNin: maskNin(rp.nin_number),
          hasNin: Boolean(rp.nin_number || rp.nin_id_card_image),
          hasSelfie: Boolean(rp.live_selfie || rp.rider_profile || user.avatar),
          ridersCardUri: rp.riders_card || "",
          driverLicenseUri: rp.driver_license || "",
          vehicleInsuranceUri: rp.vehicle_insurance || "",
          roadWorthinessUri: rp.road_worthiness || "",
          lasaaPermitUri: rp.lasaa_permit || "",
          nipostPermitUri: rp.nipost_permit || "",
        });
      } catch (error) {
        console.log("Failed to refresh rider profile:", error);
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [
      propAvatarUri,
      propFullName,
      propPhoneNumber,
      propPlateNumber,
      propRating,
      propTotalTrips,
      propVehicleType,
    ]
  );

  useEffect(() => {
    loadRiderProfile(false);
  }, [loadRiderProfile]);

  const handleOpenEditVehicle = () => {
    if (onEditVehicle) {
      onEditVehicle();
      return;
    }

    setEditForm({
      vehicle_type: profileState.rawVehicleType,
      plate_number: profileState.plateNumber,
      vehicle_make: profileState.vehicleMake,
      vehicle_model: profileState.vehicleModel,
      vehicle_year: profileState.vehicleYear,
      vehicle_color: profileState.vehicleColor,
      vehicle_photo_uri: profileState.vehiclePhotoUri,
    });
    setEditModalVisible(true);
  };

  const handleOpenKycModal = () => {
    if (onKycDocuments) {
      onKycDocuments();
      return;
    }
    setKycDrafts({});
    setKycModalVisible(true);
  };

  const handlePickVehiclePhoto = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        "Permission Required",
        "Allow photo library access to pick a vehicle photo."
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.75,
    });

    if (!result.canceled && result.assets?.[0]?.uri) {
      setEditForm((prev) => ({
        ...prev,
        vehicle_photo_uri: result.assets[0].uri,
      }));
    }
  };

  const handlePickKycDoc = async (field: KycDocField) => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        "Permission Required",
        "Allow photo library access to select your document image."
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      quality: 0.8,
    });

    if (!result.canceled && result.assets?.[0]?.uri) {
      setKycDrafts((prev) => ({
        ...prev,
        [field]: result.assets[0].uri,
      }));
    }
  };

  const handleSaveKycDocs = async () => {
    const entries = Object.entries(kycDrafts).filter(([, uri]) => Boolean(uri)) as [
      KycDocField,
      string
    ][];

    if (entries.length === 0) {
      setKycModalVisible(false);
      return;
    }

    setIsSavingKyc(true);
    try {
      const formData = new FormData();
      entries.forEach(([field, uri]) => {
        const filename = uri.split("/").pop() || `${field}.jpg`;
        const extMatch = /\.(\w+)$/.exec(filename);
        const mimeType = extMatch
          ? `image/${extMatch[1].toLowerCase()}`
          : "image/jpeg";

        formData.append(field, {
          uri,
          name: filename,
          type: mimeType,
        } as any);
      });

      await axiosInstance.patch("auth/riders/onboarding/", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });

      await loadRiderProfile(false);
      setKycDrafts({});
      setKycModalVisible(false);
      Alert.alert(
        "Documents Submitted",
        "Your updated documents have been submitted for verification."
      );
    } catch (error: any) {
      console.log("Failed to upload KYC documents:", error?.response?.data || error);
      Alert.alert(
        "Upload Failed",
        "Could not upload your documents right now. Please try again."
      );
    } finally {
      setIsSavingKyc(false);
    }
  };

  const handleSaveVehicle = async () => {
    const isBicycleSelected = editForm.vehicle_type === "BICYCLE";
    const trimmedPlate = editForm.plate_number.trim().toUpperCase();
    const trimmedMake = editForm.vehicle_make.trim();
    const trimmedModel = editForm.vehicle_model.trim();
    const trimmedYear = editForm.vehicle_year.trim();
    const trimmedColor = editForm.vehicle_color.trim();

    if (!isBicycleSelected && !trimmedPlate) {
      Alert.alert(
        "Plate Number Required",
        `Please enter your ${
          editForm.vehicle_type === "CAR" ? "car" : "motorbike"
        } plate number.`
      );
      return;
    }

    setIsSavingVehicle(true);
    try {
      const payload: Record<string, any> = {
        vehicle_type: editForm.vehicle_type,
        vehicle_color: trimmedColor,
        vehicle_make: isBicycleSelected ? "" : trimmedMake,
        vehicle_model: isBicycleSelected ? "" : trimmedModel,
        vehicle_year: isBicycleSelected ? "" : trimmedYear,
        plate_number: isBicycleSelected ? "" : trimmedPlate,
      };

      const hasLocalPhoto =
        Boolean(editForm.vehicle_photo_uri) &&
        !/^https?:\/\//i.test(editForm.vehicle_photo_uri);

      let requestBody: Record<string, any> | FormData = payload;
      let requestConfig: Record<string, any> = {};

      if (hasLocalPhoto) {
        const formData = new FormData();
        Object.entries(payload).forEach(([key, val]) => {
          formData.append(key, val ?? "");
        });

        const uri = editForm.vehicle_photo_uri;
        const filename = uri.split("/").pop() || "vehicle.jpg";
        const extMatch = /\.(\w+)$/.exec(filename);
        const mimeType = extMatch
          ? `image/${extMatch[1].toLowerCase()}`
          : "image/jpeg";

        formData.append("vehicle_photo", {
          uri,
          name: filename,
          type: mimeType,
        } as any);

        requestBody = formData;
        requestConfig = {
          headers: { "Content-Type": "multipart/form-data" },
        };
      }

      const res = await axiosInstance.patch(
        "auth/riders/onboarding/",
        requestBody,
        requestConfig
      );
      const saved = res.data?.rider_profile || res.data || payload;

      const nextType = normalizeVehicleType(saved.vehicle_type || editForm.vehicle_type);
      const nextMake = saved.vehicle_make ?? payload.vehicle_make;
      const nextModel = saved.vehicle_model ?? payload.vehicle_model;
      const nextYear = saved.vehicle_year ? String(saved.vehicle_year) : payload.vehicle_year;
      const nextColor = saved.vehicle_color ?? payload.vehicle_color;
      const nextPlate =
        nextType === "BICYCLE" ? "" : (saved.plate_number ?? payload.plate_number);
      const nextPhoto = saved.vehicle_photo || editForm.vehicle_photo_uri || "";

      const makeModel = [nextMake, nextModel].filter(Boolean).join(" ");
      const yearColor = [nextYear, nextColor].filter(Boolean).join(" • ");
      const specs = [makeModel, yearColor].filter(Boolean).join(" — ");

      setProfileState((prev) => ({
        ...prev,
        rawVehicleType: nextType,
        vehicleLabel: VEHICLE_META[nextType].label,
        vehicleSpecs: specs,
        vehicleMake: nextMake,
        vehicleModel: nextModel,
        vehicleYear: nextYear,
        vehicleColor: nextColor,
        plateNumber: nextPlate,
        vehiclePhotoUri: nextPhoto,
      }));

      setEditModalVisible(false);
      Alert.alert("Updated", "Your vehicle setup has been saved.");
    } catch (error: any) {
      console.log("Failed to update vehicle setup:", error?.response?.data || error);
      Alert.alert(
        "Update Failed",
        "Could not save vehicle details right now. Please try again."
      );
    } finally {
      setIsSavingVehicle(false);
    }
  };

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

  const isApproved = profileState.isApproved;
  const vType = profileState.rawVehicleType;
  const isBicycle = vType === "BICYCLE";
  const isCar = vType === "CAR";
  const vehicleIcon = VEHICLE_META[vType].icon;

  const hasLicenseOrCard = isCar
    ? Boolean(profileState.driverLicenseUri)
    : Boolean(profileState.ridersCardUri);
  const hasInsurance = Boolean(profileState.vehicleInsuranceUri);
  const hasRoadWorthiness = Boolean(profileState.roadWorthinessUri);
  const hasLasaa = Boolean(profileState.lasaaPermitUri);

  const renderKycBadge = (
    verified: boolean,
    labelWhenTrue: string,
    labelWhenFalse: string,
    isOptional = false
  ) => {
    const active = isApproved || verified;
    return (
      <View className="flex-row items-center gap-1">
        <Ionicons
          name={
            active
              ? "checkmark-circle"
              : isOptional
              ? "remove-circle-outline"
              : "time-outline"
          }
          size={16}
          color={active ? "#34D399" : isOptional ? "#64748B" : "#FBBF24"}
        />
        <Text
          className={`text-[11px] font-extrabold ${
            active
              ? "text-emerald-400"
              : isOptional
              ? "text-slate-400"
              : "text-amber-400"
          }`}
        >
          {active ? labelWhenTrue : labelWhenFalse}
        </Text>
      </View>
    );
  };

  const vehicleDocItems: {
    field: KycDocField;
    title: string;
    subtitle: string;
    currentUri: string;
    optional?: boolean;
  }[] = isCar
    ? [
        {
          field: "driver_license",
          title: "Driver's License",
          subtitle: "Valid FRSC driver's license",
          currentUri: profileState.driverLicenseUri,
        },
        {
          field: "vehicle_insurance",
          title: "Vehicle Insurance",
          subtitle: "Active third-party or comprehensive certificate",
          currentUri: profileState.vehicleInsuranceUri,
        },
        {
          field: "road_worthiness",
          title: "Road Worthiness",
          subtitle: "Current vehicle road worthiness certificate",
          currentUri: profileState.roadWorthinessUri,
        },
        {
          field: "lasaa_permit",
          title: "LASAA Branding Permit",
          subtitle: "Optional — required only if vehicle has commercial branding",
          currentUri: profileState.lasaaPermitUri,
          optional: true,
        },
      ]
    : [
        {
          field: "riders_card",
          title: "Rider's Card / Class A License",
          subtitle: "Valid dispatch rider's permit or motorbike license",
          currentUri: profileState.ridersCardUri,
        },
        {
          field: "vehicle_insurance",
          title: "Bike Transit Insurance",
          subtitle: "Active motorbike insurance certificate",
          currentUri: profileState.vehicleInsuranceUri,
        },
        {
          field: "lasaa_permit",
          title: "LASAA Branding Permit",
          subtitle: "Optional — required only if dispatch box is branded",
          currentUri: profileState.lasaaPermitUri,
          optional: true,
        },
        {
          field: "nipost_permit",
          title: "NIPOST / Courier Permit",
          subtitle: "Optional courier regulatory permit",
          currentUri: profileState.nipostPermitUri,
          optional: true,
        },
      ];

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
            {/* VERIFICATION / ADMIN NOTE BANNER */}
            {!isApproved && (
              <View
                className={`rounded-3xl p-4 mb-5 border ${
                  profileState.verificationStatus === "REJECTED"
                    ? "bg-rose-950/30 border-rose-500/40"
                    : "bg-amber-500/10 border-amber-500/30"
                }`}
              >
                <Text
                  className={`text-xs font-black uppercase tracking-wider mb-1 ${
                    profileState.verificationStatus === "REJECTED"
                      ? "text-rose-400"
                      : "text-amber-400"
                  }`}
                >
                  Status: {profileState.verificationStatus.replace("_", " ")}
                </Text>

                <Text className="text-slate-200 text-xs leading-5">
                  {profileState.adminNote
                    ? profileState.adminNote
                    : profileState.verificationStatus === "UNDER_REVIEW"
                    ? "Your documents are currently being reviewed by our team."
                    : "Please review your verification details and submit any requested updates."}
                </Text>

                {(profileState.verificationStatus === "NEEDS_CORRECTION" ||
                  profileState.verificationStatus === "REJECTED" ||
                  profileState.verificationStatus === "INCOMPLETE") && (
                  <TouchableOpacity
                    onPress={handleOpenKycModal}
                    activeOpacity={0.8}
                    className="mt-3 self-start px-4 py-2 rounded-xl bg-[#E11D48]"
                  >
                    <Text className="text-white text-xs font-extrabold">
                      {isBicycle ? "Review Verification Status" : "Fix & Resubmit Details"}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            {/* PROFILE RIDER CARD (LOCKED PROFILE PHOTO) */}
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
                    <Text className="text-white text-lg font-black">
                      {profileState.fullName}
                    </Text>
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
                    <Text className="text-slate-400 text-xs mb-1.5">
                      {profileState.phoneNumber}
                    </Text>
                  ) : null}

                  <View className="flex-row items-center gap-3">
                    <View className="flex-row items-center gap-1">
                      <Ionicons name="star" size={14} color="#FBBF24" />
                      <Text className="text-amber-400 text-xs font-black">
                        {profileState.rating}
                      </Text>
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
                <TouchableOpacity
                  onPress={handleOpenEditVehicle}
                  activeOpacity={0.75}
                  className="px-3 py-1 rounded-full bg-[#E11D48]/10 border border-[#E11D48]/30"
                >
                  <Text className="text-[#E11D48] text-xs font-extrabold">Edit</Text>
                </TouchableOpacity>
              </View>

              <View className="flex-row items-center gap-3 bg-[#090D16] border border-slate-800 p-3.5 rounded-2xl">
                <View className="w-10 h-10 rounded-xl bg-[#E11D48]/10 border border-[#E11D48]/30 items-center justify-center">
                  <MaterialCommunityIcons
                    name={vehicleIcon}
                    size={22}
                    color="#E11D48"
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-slate-400 text-[10px] font-bold uppercase">
                    Dispatch Vehicle
                  </Text>
                  <Text className="text-white text-xs font-extrabold">
                    {profileState.vehicleLabel}
                  </Text>
                  {profileState.vehicleSpecs ? (
                    <Text className="text-slate-400 text-[11px] mt-0.5">
                      {profileState.vehicleSpecs}
                    </Text>
                  ) : null}
                </View>
              </View>

              {!isBicycle && (
                <View className="flex-row items-center gap-3 bg-[#090D16] border border-slate-800 p-3.5 rounded-2xl mt-3">
                  <View className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 items-center justify-center">
                    <Ionicons name="card-outline" size={20} color="#38BDF8" />
                  </View>
                  <View className="flex-1">
                    <Text className="text-slate-400 text-[10px] font-bold uppercase">
                      Plate Number
                    </Text>
                    <Text className="text-white text-xs font-extrabold tracking-wider">
                      {profileState.plateNumber || "Not provided"}
                    </Text>
                  </View>
                </View>
              )}

              {profileState.vehiclePhotoUri ? (
                <View className="mt-3 overflow-hidden rounded-2xl border border-slate-800 bg-[#090D16]">
                  <Image
                    source={{ uri: profileState.vehiclePhotoUri }}
                    className="h-40 w-full"
                    resizeMode="cover"
                  />
                </View>
              ) : null}
            </View>

            {/* KYC & VERIFICATION STATUS */}
            <View className="bg-[#111B2A] border border-slate-800 rounded-3xl p-5 mb-5">
              <View className="flex-row items-center justify-between mb-3">
                <Text className="text-white text-xs font-black uppercase tracking-wider">
                  KYC Verification Documents
                </Text>
                {!isBicycle && (
                  <TouchableOpacity onPress={handleOpenKycModal}>
                    <Text className="text-[#E11D48] text-xs font-extrabold">Manage</Text>
                  </TouchableOpacity>
                )}
              </View>

              {/* NIN — Always Locked */}
              <View className="flex-row items-center justify-between py-2.5 border-b border-slate-800/80">
                <View className="flex-row items-center gap-2.5 flex-1">
                  <Ionicons name="id-card-outline" size={18} color="#94A3B8" />
                  <View>
                    <Text className="text-slate-200 text-xs font-bold">
                      NIN & Identity Verification
                    </Text>
                    {profileState.maskedNin ? (
                      <Text className="text-slate-400 text-[10px]">
                        {profileState.maskedNin} • Locked
                      </Text>
                    ) : null}
                  </View>
                </View>
                {renderKycBadge(profileState.hasNin, "Verified & Locked", "Pending")}
              </View>

              {/* Live Selfie — Always Locked */}
              <View
                className={`flex-row items-center justify-between py-2.5 ${
                  !isBicycle ? "border-b border-slate-800/80" : ""
                }`}
              >
                <View className="flex-row items-center gap-2.5">
                  <Ionicons name="lock-closed-outline" size={18} color="#94A3B8" />
                  <Text className="text-slate-200 text-xs font-bold">
                    Live Selfie / Profile Photo
                  </Text>
                </View>
                {renderKycBadge(profileState.hasSelfie, "Locked", "Pending")}
              </View>

              {/* Motorbike / Car Specific Documents Only (Hidden for Bicycle) */}
              {!isBicycle && (
                <>
                  <View className="flex-row items-center justify-between py-2.5 border-b border-slate-800/80">
                    <View className="flex-row items-center gap-2.5">
                      <Ionicons name="ribbon-outline" size={18} color="#94A3B8" />
                      <Text className="text-slate-200 text-xs font-bold">
                        {isCar ? "Driver's License" : "Rider's Card / Class A"}
                      </Text>
                    </View>
                    {renderKycBadge(hasLicenseOrCard, "Submitted", "Required")}
                  </View>

                  <View className="flex-row items-center justify-between py-2.5 border-b border-slate-800/80">
                    <View className="flex-row items-center gap-2.5">
                      <Ionicons
                        name="shield-checkmark-outline"
                        size={18}
                        color="#94A3B8"
                      />
                      <Text className="text-slate-200 text-xs font-bold">
                        {isCar ? "Vehicle Insurance" : "Bike Transit Insurance"}
                      </Text>
                    </View>
                    {renderKycBadge(hasInsurance, "Submitted", "Required")}
                  </View>

                  {isCar && (
                    <View className="flex-row items-center justify-between py-2.5 border-b border-slate-800/80">
                      <View className="flex-row items-center gap-2.5">
                        <Ionicons name="car-sport-outline" size={18} color="#94A3B8" />
                        <Text className="text-slate-200 text-xs font-bold">
                          Road Worthiness
                        </Text>
                      </View>
                      {renderKycBadge(hasRoadWorthiness, "Submitted", "Required")}
                    </View>
                  )}

                  <View className="flex-row items-center justify-between py-2.5">
                    <View className="flex-row items-center gap-2.5">
                      <Ionicons name="document-text-outline" size={18} color="#94A3B8" />
                      <Text className="text-slate-200 text-xs font-bold">
                        LASAA Branding Permit
                      </Text>
                    </View>
                    {renderKycBadge(hasLasaa, "Uploaded", "Optional", true)}
                  </View>
                </>
              )}
            </View>

            {/* SETTINGS TOGGLE */}
            <View className="bg-[#111B2A] border border-slate-800 rounded-3xl p-5 mb-5 flex-row items-center justify-between">
              <View className="flex-row items-center gap-3 flex-1 mr-2">
                <View className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 items-center justify-center">
                  <Ionicons name="flash-outline" size={20} color="#FBBF24" />
                </View>
                <View className="flex-1">
                  <Text className="text-white text-xs font-extrabold">
                    Auto-Accept Orders
                  </Text>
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
                  <Text className="text-white text-xs font-black">
                    Switch to Customer Mode
                  </Text>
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

      {/* EDIT VEHICLE MODAL */}
      <Modal
        visible={editModalVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setEditModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          className="flex-1 justify-end bg-black/80"
        >
          <View
            className="rounded-t-3xl border-t border-slate-800 bg-[#111B2A] px-5 pt-5"
            style={{ paddingBottom: Math.max(insets.bottom, 20) + 12 }}
          >
            <View className="flex-row items-center justify-between mb-4">
              <Text className="text-white text-base font-black">
                Edit Vehicle Setup
              </Text>
              <TouchableOpacity
                onPress={() => setEditModalVisible(false)}
                className="w-9 h-9 rounded-full bg-slate-900 border border-slate-800 items-center justify-center"
              >
                <Ionicons name="close" size={18} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            <Text className="text-slate-400 text-[11px] font-bold uppercase mb-2">
              Select Dispatch Vehicle
            </Text>
            <View className="flex-row gap-2.5 mb-4">
              {(["BICYCLE", "MOTORCYCLE", "CAR"] as VehicleKind[]).map((kind) => {
                const selected = editForm.vehicle_type === kind;
                return (
                  <TouchableOpacity
                    key={kind}
                    activeOpacity={0.8}
                    onPress={() =>
                      setEditForm((prev) => ({ ...prev, vehicle_type: kind }))
                    }
                    className={`flex-1 items-center py-3 rounded-2xl border ${
                      selected
                        ? "bg-[#E11D48]/15 border-[#E11D48]"
                        : "bg-[#090D16] border-slate-800"
                    }`}
                  >
                    <MaterialCommunityIcons
                      name={VEHICLE_META[kind].icon}
                      size={22}
                      color={selected ? "#E11D48" : "#94A3B8"}
                    />
                    <Text
                      className={`text-xs font-extrabold mt-1 ${
                        selected ? "text-white" : "text-slate-400"
                      }`}
                    >
                      {VEHICLE_META[kind].shortLabel}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {editForm.vehicle_type === "BICYCLE" ? (
              <View className="mb-3">
                <Text className="text-slate-400 text-[11px] font-bold uppercase mb-1.5">
                  Bicycle Brand / Color (Optional)
                </Text>
                <TextInput
                  value={editForm.vehicle_color}
                  onChangeText={(txt) =>
                    setEditForm((prev) => ({ ...prev, vehicle_color: txt }))
                  }
                  placeholder="e.g. Black Sport Bicycle"
                  placeholderTextColor="#64748B"
                  className="h-12 rounded-2xl border border-slate-800 bg-[#090D16] px-4 text-xs font-semibold text-white"
                />
              </View>
            ) : (
              <>
                <View className="mb-3">
                  <Text className="text-slate-400 text-[11px] font-bold uppercase mb-1.5">
                    Plate Number *
                  </Text>
                  <TextInput
                    value={editForm.plate_number}
                    onChangeText={(txt) =>
                      setEditForm((prev) => ({ ...prev, plate_number: txt }))
                    }
                    autoCapitalize="characters"
                    placeholder="e.g. KJA-482-QA"
                    placeholderTextColor="#64748B"
                    className="h-12 rounded-2xl border border-slate-800 bg-[#090D16] px-4 text-xs font-bold text-white"
                  />
                </View>

                <View className="flex-row gap-2.5 mb-3">
                  <View className="flex-1">
                    <Text className="text-slate-400 text-[11px] font-bold uppercase mb-1.5">
                      Make
                    </Text>
                    <TextInput
                      value={editForm.vehicle_make}
                      onChangeText={(txt) =>
                        setEditForm((prev) => ({ ...prev, vehicle_make: txt }))
                      }
                      placeholder={
                        editForm.vehicle_type === "CAR" ? "e.g. Toyota" : "e.g. Bajaj"
                      }
                      placeholderTextColor="#64748B"
                      className="h-12 rounded-2xl border border-slate-800 bg-[#090D16] px-4 text-xs font-semibold text-white"
                    />
                  </View>

                  <View className="flex-1">
                    <Text className="text-slate-400 text-[11px] font-bold uppercase mb-1.5">
                      Model
                    </Text>
                    <TextInput
                      value={editForm.vehicle_model}
                      onChangeText={(txt) =>
                        setEditForm((prev) => ({ ...prev, vehicle_model: txt }))
                      }
                      placeholder={
                        editForm.vehicle_type === "CAR" ? "e.g. Corolla" : "e.g. Boxer BM100"
                      }
                      placeholderTextColor="#64748B"
                      className="h-12 rounded-2xl border border-slate-800 bg-[#090D16] px-4 text-xs font-semibold text-white"
                    />
                  </View>
                </View>

                <View className="flex-row gap-2.5 mb-3">
                  <View className="flex-1">
                    <Text className="text-slate-400 text-[11px] font-bold uppercase mb-1.5">
                      Year
                    </Text>
                    <TextInput
                      value={editForm.vehicle_year}
                      onChangeText={(txt) =>
                        setEditForm((prev) => ({ ...prev, vehicle_year: txt }))
                      }
                      keyboardType="numeric"
                      maxLength={4}
                      placeholder="e.g. 2019"
                      placeholderTextColor="#64748B"
                      className="h-12 rounded-2xl border border-slate-800 bg-[#090D16] px-4 text-xs font-semibold text-white"
                    />
                  </View>

                  <View className="flex-1">
                    <Text className="text-slate-400 text-[11px] font-bold uppercase mb-1.5">
                      Color
                    </Text>
                    <TextInput
                      value={editForm.vehicle_color}
                      onChangeText={(txt) =>
                        setEditForm((prev) => ({ ...prev, vehicle_color: txt }))
                      }
                      placeholder="e.g. Red / Black"
                      placeholderTextColor="#64748B"
                      className="h-12 rounded-2xl border border-slate-800 bg-[#090D16] px-4 text-xs font-semibold text-white"
                    />
                  </View>
                </View>
              </>
            )}

            <View className="mb-4">
              <Text className="text-slate-400 text-[11px] font-bold uppercase mb-1.5">
                Vehicle Photo
              </Text>
              <TouchableOpacity
                onPress={handlePickVehiclePhoto}
                activeOpacity={0.8}
                className="flex-row items-center justify-between rounded-2xl border border-slate-800 bg-[#090D16] px-4 py-3"
              >
                <View className="flex-row items-center gap-2.5 flex-1">
                  <Ionicons name="image-outline" size={18} color="#38BDF8" />
                  <Text
                    numberOfLines={1}
                    className="text-xs font-semibold text-slate-200 flex-1"
                  >
                    {editForm.vehicle_photo_uri
                      ? "Change Vehicle Photo"
                      : "Choose Vehicle Photo"}
                  </Text>
                </View>
                <Text className="text-[11px] font-bold text-[#E11D48]">Browse</Text>
              </TouchableOpacity>

              {editForm.vehicle_photo_uri ? (
                <View className="mt-2.5 overflow-hidden rounded-2xl border border-slate-800 bg-[#090D16]">
                  <Image
                    source={{ uri: editForm.vehicle_photo_uri }}
                    className="h-28 w-full"
                    resizeMode="cover"
                  />
                </View>
              ) : null}
            </View>

            <TouchableOpacity
              activeOpacity={0.85}
              disabled={isSavingVehicle}
              onPress={handleSaveVehicle}
              className="h-13 py-3.5 rounded-2xl bg-[#E11D48] items-center justify-center flex-row"
            >
              {isSavingVehicle ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text className="text-white text-xs font-black">
                  Save Vehicle Details
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* MANAGE KYC DOCUMENTS MODAL (MOTORBIKE / CAR ONLY — NIN & PHOTO LOCKED) */}
      <Modal
        visible={kycModalVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setKycModalVisible(false)}
      >
        <View className="flex-1 justify-end bg-black/80">
          <View
            className="max-h-[85%] rounded-t-3xl border-t border-slate-800 bg-[#111B2A] px-5 pt-5"
            style={{ paddingBottom: Math.max(insets.bottom, 20) + 12 }}
          >
            <View className="flex-row items-center justify-between mb-3">
              <Text className="text-white text-base font-black">
                Vehicle & Permit Documents
              </Text>
              <TouchableOpacity
                onPress={() => setKycModalVisible(false)}
                className="w-9 h-9 rounded-full bg-slate-900 border border-slate-800 items-center justify-center"
              >
                <Ionicons name="close" size={18} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            <Text className="text-slate-400 text-[11px] leading-4 mb-4">
              Your NIN and profile selfie are permanently locked. Upload or update your{" "}
              {isCar ? "car" : "motorbike"} documents below.
            </Text>

            <ScrollView showsVerticalScrollIndicator={false} className="mb-4">
              {vehicleDocItems.map((doc) => {
                const draftUri = kycDrafts[doc.field];
                const displayUri = draftUri || doc.currentUri;

                return (
                  <View
                    key={doc.field}
                    className="rounded-2xl border border-slate-800 bg-[#090D16] p-3.5 mb-3"
                  >
                    <View className="flex-row items-center justify-between">
                      <View className="flex-1 pr-3">
                        <View className="flex-row items-center gap-2">
                          <Text className="text-white text-xs font-extrabold">
                            {doc.title}
                          </Text>
                          {doc.optional && (
                            <Text className="text-[10px] font-bold text-slate-400">
                              (Optional)
                            </Text>
                          )}
                        </View>
                        <Text className="text-slate-400 text-[10px] mt-0.5">
                          {doc.subtitle}
                        </Text>
                      </View>

                      <TouchableOpacity
                        onPress={() => handlePickKycDoc(doc.field)}
                        activeOpacity={0.8}
                        className="px-3 py-1.5 rounded-xl bg-[#E11D48]/15 border border-[#E11D48]/40"
                      >
                        <Text className="text-[#E11D48] text-[11px] font-extrabold">
                          {displayUri ? "Replace" : "Upload"}
                        </Text>
                      </TouchableOpacity>
                    </View>

                    {displayUri ? (
                      <View className="mt-2.5 overflow-hidden rounded-xl border border-slate-800">
                        <Image
                          source={{ uri: displayUri }}
                          className="h-24 w-full"
                          resizeMode="cover"
                        />
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </ScrollView>

            <TouchableOpacity
              activeOpacity={0.85}
              disabled={isSavingKyc}
              onPress={handleSaveKycDocs}
              className="h-13 py-3.5 rounded-2xl bg-[#E11D48] items-center justify-center flex-row"
            >
              {isSavingKyc ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text className="text-white text-xs font-black">
                  Save & Submit Documents
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}