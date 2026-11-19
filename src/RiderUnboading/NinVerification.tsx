import React, { useState, useEffect } from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  TextInput,
  Alert,
  Linking,
  ActivityIndicator,
  Modal,
} from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import axiosInstance, { verifyNinRealtime } from "../api/client";
import AsyncStorage from "@react-native-async-storage/async-storage";

interface NinData {
  nin_number: string;
  nin_cardUri: string;
  live_selfieUri: string;
}

interface NinVerificationProps {
  onBack: () => void;
  onNext: (data: NinData) => void;
}

export default function NinVerification({ onBack, onNext }: NinVerificationProps) {
  const [ninNumber, setNinNumber] = useState("");
  const [ninCardUri, setNinCardUri] = useState("");
  const [liveSelfieUri, setLiveSelfieUri] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);

  // Custom modal state for image source selection
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [activeImageType, setActiveImageType] = useState<"card" | "selfie">("card");

  // Load saved drafts silently on mount
  useEffect(() => {
    (async () => {
      try {
        const savedNin = await AsyncStorage.getItem("draft_nin");
        const savedCard = await AsyncStorage.getItem("draft_nin_card");
        const savedSelfie = await AsyncStorage.getItem("draft_selfie");
        
        if (savedNin && !ninNumber) setNinNumber(savedNin);
        if (savedCard && !ninCardUri) setNinCardUri(savedCard);
        if (savedSelfie && !liveSelfieUri) setLiveSelfieUri(savedSelfie);
      } catch (e) {
        console.error("Failed to load draft", e);
      }
    })();
  }, []);

  const handleNinChange = (text: string) => {
    const cleaned = text.replace(/[^0-9]/g, "");
    setNinNumber(cleaned);
    AsyncStorage.setItem("draft_nin", cleaned).catch(() => {});
  };

  const handleSetCard = async (uri: string) => {
    setNinCardUri(uri);
    await AsyncStorage.setItem("draft_nin_card", uri);
  };

  const handleSetSelfie = async (uri: string) => {
    setLiveSelfieUri(uri);
    await AsyncStorage.setItem("draft_selfie", uri);
  };

  // Open custom modal for specific image target
  const openImageModal = (type: "card" | "selfie") => {
    setActiveImageType(type);
    setIsModalVisible(true);
  };

  // Gallery Picker (100% crash-free on Redmi / Android)
  const pickFromGallery = async () => {
    setIsModalVisible(false);
    try {
      const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permissionResult.granted) {
        Alert.alert("Permission Required", "Gallery access permission is required.");
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.5,
        maxWidth: 800,
        maxHeight: 800,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const uri = result.assets[0].uri;
        if (activeImageType === "card") {
          await handleSetCard(uri);
        } else {
          await handleSetSelfie(uri);
        }
      }
    } catch (error) {
      console.error("Gallery pick error:", error);
      Alert.alert("Error", "Could not load image from gallery.");
    }
  };

  // Safe Camera Capture for Redmi
  const snapWithCamera = async () => {
    setIsModalVisible(false);
    try {
      let { status } = await ImagePicker.getCameraPermissionsAsync();
      if (status !== "granted") {
        const permissionResult = await ImagePicker.requestCameraPermissionsAsync();
        status = permissionResult.status;
      }

      if (status !== "granted") {
        Alert.alert("Permission Required", "Camera access is required to take photos.");
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false, 
        quality: 0.4, 
        maxWidth: 800, 
        maxHeight: 800,
        skipProcessing: true, // Prevents MIUI hardware buffer overflow
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const uri = result.assets[0].uri;
        if (activeImageType === "card") {
          await handleSetCard(uri);
        } else {
          await handleSetSelfie(uri);
        }
      }
    } catch (error) {
      console.error("Camera error:", error);
      Alert.alert("Error", "Something went wrong while opening the camera.");
    }
  };

  const handleContinue = async () => {
    if (!ninNumber.trim() || ninNumber.length !== 11) {
      setErrorMessage("Please enter a valid 11-digit National Identification Number (NIN).");
      return;
    }

    setErrorMessage("");
    setIsVerifying(true);

    try {
      // 1. Verify NIN in real time
      const result = await verifyNinRealtime(ninNumber.trim());

      if (result.verified) {
        // 2. Build multipart FormData payload for Django backend
        const formData = new FormData();
        formData.append("nin_number", ninNumber.trim());

        if (ninCardUri) {
          const filename = ninCardUri.split("/").pop() || "nin_card.jpg";
          const match = /\.(\w+)$/.exec(filename);
          const type = match ? `image/${match[1]}` : "image/jpeg";
          formData.append("nin_id_card_image", {
            uri: ninCardUri,
            name: filename,
            type,
          } as any);
        }

        if (liveSelfieUri) {
          const filename = liveSelfieUri.split("/").pop() || "live_selfie.jpg";
          const match = /\.(\w+)$/.exec(filename);
          const type = match ? `image/${match[1]}` : "image/jpeg";
          formData.append("live_selfie", {
            uri: liveSelfieUri,
            name: filename,
            type,
          } as any);
        }

        // 3. Send PATCH request to backend onboarding endpoint
        await axiosInstance.patch("auth/riders/onboarding/", formData, {
          headers: {
            "Content-Type": "multipart/form-data",
          },
        });

        Alert.alert("Identity Verified!", "Your NIN and documents have been saved successfully.", [
          {
            text: "Continue",
            onPress: async () => {
              await AsyncStorage.multiRemove(["draft_nin", "draft_nin_card", "draft_selfie"]);
              
              onNext({
                nin_number: ninNumber.trim(),
                ninCardUri: ninCardUri || "",
                nin_cardUri: ninCardUri || "",
                liveSelfieUri: liveSelfieUri || "",
                live_selfieUri: liveSelfieUri || "",
              } as any);
            },
          },
        ]);
      } else {
        setErrorMessage(result.message || "NIN verification failed. Please check the number.");
      }
    } catch (error: any) {
      console.error("NIN Verification / Upload Error:", error.response?.data || error);
      const apiMsg = error.response?.data?.message || error.response?.data?.error || error.response?.data?.nin_number?.[0];
      setErrorMessage(apiMsg || "Failed to verify or upload NIN details. Please check your connection.");
    } finally {
      setIsVerifying(false);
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
            Identity Verification
          </Text>

          <Text className="text-[16px] leading-[23px] font-medium text-[#91A9C1] mt-2">
            Enter your National Identification Number (NIN). Photo uploads are optional.
          </Text>

          {errorMessage ? (
            <View className="bg-red-50 border border-red-200 rounded-lg p-3 mt-4">
              <Text className="text-red-600 text-sm font-medium">{errorMessage}</Text>
            </View>
          ) : null}

          {/* NIN Number Input */}
          <View className="mt-7">
            <Text className="text-[14px] font-semibold text-[#91A9C1] mb-2">
              11-Digit NIN Number <Text className="text-[#FF4D6D]">*</Text>
            </Text>
            <TextInput
              value={ninNumber}
              onChangeText={handleNinChange}
              maxLength={11}
              keyboardType="number-pad"
              placeholder="Enter your 11-digit NIN"
              placeholderTextColor="#91A9C1"
              className="h-[52px] w-full rounded-[10px] border border-[#DCEAF2] bg-white px-4 text-[16px] text-[#001F3F] tracking-widest font-bold"
            />
          </View>

          {/* NIN Card Upload (Optional) */}
          <View className="mt-6">
            <Text className="text-[14px] font-semibold text-[#91A9C1] mb-2">
              NIN Slip / Card Photo <Text className="text-slate-400 font-normal">(Optional)</Text>
            </Text>

            <TouchableOpacity
              onPress={() => openImageModal("card")}
              className="h-[120px] w-full rounded-[12px] border-2 border-dashed border-[#DCEAF2] bg-white items-center justify-center overflow-hidden"
            >
              {ninCardUri ? (
                <Image source={{ uri: ninCardUri }} className="w-full h-full" resizeMode="cover" />
              ) : (
                <View className="items-center">
                  <Ionicons name="document-text-outline" size={32} color="#2587C8" />
                  <Text className="text-[#001F3F] font-bold text-sm mt-2">Tap to Add NIN Card</Text>
                  <Text className="text-[#91A9C1] text-xs mt-0.5">Take photo or choose from gallery</Text>
                </View>
              )}
            </TouchableOpacity>
          </View>

          {/* Live Selfie Capture (Optional) */}
          <View className="mt-6">
            <Text className="text-[14px] font-semibold text-[#91A9C1] mb-2">
              Live Selfie <Text className="text-slate-400 font-normal">(Optional)</Text>
            </Text>

            <TouchableOpacity
              onPress={() => openImageModal("selfie")}
              className="h-[120px] w-full rounded-[12px] border-2 border-dashed border-[#DCEAF2] bg-white items-center justify-center overflow-hidden"
            >
              {liveSelfieUri ? (
                <Image source={{ uri: liveSelfieUri }} className="w-full h-full" resizeMode="cover" />
              ) : (
                <View className="items-center">
                  <Ionicons name="camera-outline" size={32} color="#00C2D1" />
                  <Text className="text-[#001F3F] font-bold text-sm mt-2">Tap to Add Selfie</Text>
                  <Text className="text-[#91A9C1] text-xs mt-0.5">Take photo or choose from gallery</Text>
                </View>
              )}
            </TouchableOpacity>
          </View>

          {/* Verification / Continue Button */}
          <TouchableOpacity
            onPress={handleContinue}
            disabled={isVerifying}
            activeOpacity={0.8}
            className="h-[52px] w-full rounded-[10px] bg-[#00C2D1] mt-8 items-center justify-center flex-row"
          >
            {isVerifying ? (
              <View className="flex-row items-center">
                <ActivityIndicator color="#FFFFFF" size="small" />
                <Text className="text-white text-[16px] font-bold ml-2">Verifying NIN...</Text>
              </View>
            ) : (
              <>
                <Text className="text-white text-[16px] font-bold">Verify & Continue</Text>
                <Ionicons name="arrow-forward" size={19} color="#FFFFFF" style={{ marginLeft: 8 }} />
              </>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* CUSTOM SLEEK POPUP MODAL */}
      <Modal
        visible={isModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsModalVisible(false)}
      >
        <View className="flex-1 bg-black/60 items-center justify-center px-6">
          <View className="w-full max-w-[320px] bg-white rounded-2xl p-6 shadow-2xl border border-slate-100">
            
            {/* Modal Header */}
            <View className="flex-row items-center justify-between mb-4">
              <View>
                <Text className="text-[#001F3F] text-lg font-black">
                  Upload {activeImageType === "card" ? "NIN Card" : "Selfie"}
                </Text>
                <Text className="text-slate-400 text-xs mt-0.5">
                  Choose your preferred image source
                </Text>
              </View>
              <TouchableOpacity 
                onPress={() => setIsModalVisible(false)}
                className="w-8 h-8 rounded-full bg-slate-100 items-center justify-center"
              >
                <Ionicons name="close" size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            {/* Option 1: Take Photo */}
            <TouchableOpacity
              onPress={snapWithCamera}
              activeOpacity={0.8}
              className="h-[52px] w-full rounded-xl bg-[#00C2D1] flex-row items-center justify-center mb-3 shadow-sm"
            >
              <Ionicons name="camera-outline" size={20} color="#FFFFFF" />
              <Text className="text-white font-bold text-sm ml-2">Take New Photo</Text>
            </TouchableOpacity>

            {/* Option 2: Choose from Gallery */}
            <TouchableOpacity
              onPress={pickFromGallery}
              activeOpacity={0.8}
              className="h-[52px] w-full rounded-xl bg-[#F0F4F8] border border-[#DCEAF2] flex-row items-center justify-center mb-2"
            >
              <MaterialCommunityIcons name="image-outline" size={20} color="#001F3F" />
              <Text className="text-[#001F3F] font-bold text-sm ml-2">Choose from Gallery</Text>
            </TouchableOpacity>

            {/* Cancel Button */}
            <TouchableOpacity
              onPress={() => setIsModalVisible(false)}
              activeOpacity={0.7}
              className="py-3 items-center mt-1"
            >
              <Text className="text-slate-400 font-semibold text-xs">Cancel</Text>
            </TouchableOpacity>

          </View>
        </View>
      </Modal>

    </SafeAreaView>
  );
}