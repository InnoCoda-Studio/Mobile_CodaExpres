import React, { useState, useEffect } from "react";
import {
  Alert,
  ActivityIndicator,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  TextInput,
  Linking,
} from "react-native";
import * as Location from "expo-location";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import axiosInstance from "../api/client";

interface RiderInfoData {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  residential_address: string;
}

interface RiderInfoProp {
  firstName: string;
  lastName: string;
  phoneNumber: string;
  email: string;
  onBack: () => void;
  onNext: (data: RiderInfoData) => void;
}

export default function RiderInfo_1({
  firstName: initialFirstName,
  lastName: initialLastName,
  phoneNumber,
  email: initialEmail,
  onBack,
  onNext,
}: RiderInfoProp) {
  const [firstName, setFirstName] = useState(initialFirstName || "");
  const [lastName, setLastName] = useState(initialLastName || "");
  const [email, setEmail] = useState(initialEmail || "");
  const [phone, setPhone] = useState(phoneNumber || "");
  const [address, setAddress] = useState("");

  const [errorMessage, setErrorMessage] = useState("");
  const [isLocating, setIsLocating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Fetch existing profile details if returning user logged in directly
  useEffect(() => {
    (async () => {
      try {
        const res = await axiosInstance.get("auth/users/me/");
        const user = res.data;
        if (user) {
          if (!firstName && user.first_name) setFirstName(user.first_name);
          if (!lastName && user.last_name) setLastName(user.last_name);
          if (!email && user.email) setEmail(user.email);
          if (!phone && user.phone_number) setPhone(user.phone_number);
          if (!address && user.rider_profile?.residential_address) {
            setAddress(user.rider_profile.residential_address);
          }
        }
      } catch (e) {
        console.log("Could not pre-fill user profile:", e);
      }
    })();
  }, []);

  const handleDetectLocation = async () => {
    try {
      setIsLocating(true);

      let { status, canAskAgain } = await Location.getForegroundPermissionsAsync();

      if (status !== "granted") {
        const permissionResult = await Location.requestForegroundPermissionsAsync();
        status = permissionResult.status;
        canAskAgain = permissionResult.canAskAgain;
      }

      if (status !== "granted") {
        if (!canAskAgain) {
          Alert.alert(
            "Location Permission Required",
            "Location access is permanently disabled for CodaExpress. Please open your device settings to enable location permissions.",
            [
              { text: "Cancel", style: "cancel" },
              { text: "Open Settings", onPress: () => Linking.openSettings() },
            ]
          );
        } else {
          Alert.alert("Permission Denied", "Please allow location access to auto-detect your address.");
        }
        setIsLocating(false);
        return;
      }

      let location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });

      let reverseGeocode = await Location.reverseGeocodeAsync({
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
      });

      if (reverseGeocode.length > 0) {
        let place = reverseGeocode[0];
        let formattedAddress = `${place.street || ""}, ${place.subregion || place.district || ""}, ${place.city || "Lagos"}`.replace(/^,\s/, "");
        setAddress(formattedAddress.trim());
      } else {
        Alert.alert("Error", "Could not determine exact address. Please type it manually.");
      }
    } catch (error) {
      console.error("Location error:", error);
      Alert.alert("Error", "Failed to fetch location. Please check your GPS settings.");
    } finally {
      setIsLocating(false);
    }
  };

  const handleContinue = async () => {
    if (!firstName.trim() || !lastName.trim() || !email.trim() || !address.trim()) {
      setErrorMessage("Please ensure all fields are filled out correctly.");
      return;
    }

    setErrorMessage("");
    setIsSaving(true);

    try {
      // 1. Update User model basic details (first_name, last_name, email)
      await axiosInstance.patch("auth/users/me/", {
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        email: email.trim(),
      });

      // 2. Save residential_address to RiderProfile onboarding endpoint
      await axiosInstance.patch("auth/riders/onboarding/", {
        residential_address: address.trim(),
      });

      // 3. Pass updated values to parent App state & advance to NIN verification
      onNext({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: phone,
        email: email.trim(),
        residential_address: address.trim(),
      });
    } catch (error: any) {
      console.error("Error saving personal info:", error.response?.data || error);
      const apiMsg =
        error.response?.data?.error ||
        error.response?.data?.detail ||
        error.response?.data?.email?.[0] ||
        "Failed to save your information. Please check your connection.";
      setErrorMessage(apiMsg);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-[#F8FCFE]">
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 30 }}
      >
        {/* Header */}
        <View className="h-[105px] flex-row items-center justify-center relative">
          <TouchableOpacity
            onPress={onBack}
            className="absolute left-5 top-7 w-12 h-12 items-center justify-center"
          >
            <Ionicons name="chevron-back" size={30} color="#001F3F" />
          </TouchableOpacity>

          <View className="flex-row items-center">
            <Image
              source={require("../../assets/codaexpress-logo.png")}
              className="w-[42px] h-[42px]"
              resizeMode="contain"
            />
            <Text className="text-[#001F3F] text-[22px] font-extrabold ml-1">
              Coda<Text className="text-[#FF4D6D]">Express</Text>
            </Text>
          </View>
        </View>

        {/* Main Content */}
        <View className="px-7">
          <Text className="text-[28px] leading-[36px] font-black text-[#001F3F]">
            Your Information
          </Text>

          <Text className="text-[16px] leading-[23px] font-medium text-[#91A9C1] mt-2">
            Confirm your signup details. Edit if anything is incorrect.
          </Text>

          {errorMessage ? (
            <View className="bg-red-50 border border-red-200 rounded-lg p-3 mt-4">
              <Text className="text-red-600 text-sm font-medium">{errorMessage}</Text>
            </View>
          ) : null}

          {/* First Name */}
          <View className="mt-5">
            <Text className="text-[14px] font-semibold text-[#91A9C1] mb-2">
              First Name
            </Text>
            <TextInput
              value={firstName}
              onChangeText={setFirstName}
              placeholder="Enter your first name"
              placeholderTextColor="#91A9C1"
              className="h-[52px] w-full rounded-[10px] border border-[#DCEAF2] bg-white px-4 text-[15px] text-[#001F3F]"
            />
          </View>

          {/* Last Name */}
          <View className="mt-5">
            <Text className="text-[14px] font-semibold text-[#91A9C1] mb-2">
              Last Name
            </Text>
            <TextInput
              value={lastName}
              onChangeText={setLastName}
              placeholder="Enter your last name"
              placeholderTextColor="#91A9C1"
              className="h-[52px] w-full rounded-[10px] border border-[#DCEAF2] bg-white px-4 text-[15px] text-[#001F3F]"
            />
          </View>

          {/* Phone Number (Locked & Unchangeable) */}
          <View className="mt-5">
            <Text className="text-[14px] font-semibold text-[#91A9C1] mb-2">
              Phone Number (Verified)
            </Text>
            <View className="h-[52px] w-full rounded-[10px] border border-[#DCEAF2] bg-gray-100 flex-row items-center px-4">
              <TextInput
                value={phone}
                editable={false}
                className="flex-1 text-[15px] text-gray-500"
              />
              <View className="bg-[#12C86B] rounded-full px-3 py-1.5">
                <Text className="text-white text-[11px] font-bold">Verified</Text>
              </View>
            </View>
          </View>

          {/* Email */}
          <View className="mt-5">
            <Text className="text-[14px] font-semibold text-[#91A9C1] mb-2">
              Email Address
            </Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              placeholder="you@example.com"
              placeholderTextColor="#91A9C1"
              className="h-[52px] w-full rounded-[10px] border border-[#DCEAF2] bg-white px-4 text-[15px] text-[#001F3F]"
            />
          </View>

          {/* Residential Address */}
          <View className="mt-5">
            <View className="flex-row justify-between items-center mb-2">
              <Text className="text-[14px] font-semibold text-[#91A9C1]">
                Residential Address <Text className="text-red-500">*</Text>
              </Text>

              {/* GPS Auto-Detect Button */}
              <TouchableOpacity
                onPress={handleDetectLocation}
                className="flex-row items-center bg-[#EDF5FA] px-2.5 py-1 rounded-md"
              >
                {isLocating ? (
                  <ActivityIndicator size="small" color="#2587C8" />
                ) : (
                  <>
                    <Ionicons name="locate" size={14} color="#2587C8" />
                    <Text className="text-[#2587C8] text-xs font-bold ml-1">Auto-Detect</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>

            <View className="h-[52px] w-full rounded-[10px] border border-[#DCEAF2] bg-white flex-row items-center px-4">
              <TextInput
                value={address}
                onChangeText={setAddress}
                placeholder="e.g. 14 Admiralty Way, Lekki Phase 1"
                placeholderTextColor="#91A9C1"
                className="flex-1 text-[15px] text-[#001F3F]"
              />

              <Ionicons name="location-outline" size={22} color="#2587C8" />
            </View>
          </View>

          {/* Continue Button */}
          <TouchableOpacity
            onPress={handleContinue}
            disabled={isSaving}
            activeOpacity={0.8}
            className="h-[52px] w-full rounded-[10px] bg-[#00C2D1] mt-8 items-center justify-center flex-row"
          >
            {isSaving ? (
              <View className="flex-row items-center">
                <ActivityIndicator color="#FFFFFF" size="small" />
                <Text className="text-white text-[16px] font-bold ml-2">Saving Info...</Text>
              </View>
            ) : (
              <>
                <Text className="text-white text-[16px] font-bold">Continue</Text>
                <Ionicons name="arrow-forward" size={19} color="#FFFFFF" style={{ marginLeft: 8 }} />
              </>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}