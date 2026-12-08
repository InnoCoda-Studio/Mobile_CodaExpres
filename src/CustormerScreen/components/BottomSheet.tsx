import React, { useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Image,
  ScrollView,
  useWindowDimensions,
} from "react-native";

import {
  Gesture,
  GestureDetector,
} from "react-native-gesture-handler";

import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
} from "react-native-reanimated";

import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type VehicleType = "Motorbike" | "Bicycle" | "Car";

interface BottomSheetProps {
  bottomOffset?: number;
  maxDrag?: number;
  destination?: string | null;
  onVehicleSelect?: (vehicle: VehicleType) => void;
  onSearchPress?: () => void;
  onLocationPress?: (location: string) => void;
}

const VEHICLES = [
  {
    name: "Motorbike" as VehicleType,
    subtitle: "Fast delivery",
    image: require("../../../assets/bike-man-on-rider.png"),
  },
  {
    name: "Bicycle" as VehicleType,
    subtitle: "Small parcels",
    image: require("../../../assets/bisycle_move.png"),
  },
  {
    name: "Car" as VehicleType,
    subtitle: "Large packages",
    image: require("../../../assets/car.png"),
  },
];

const RECENT_LOCATIONS = [
  { id: "1", name: "Ilaje", address: "Lagos, Nigeria" },
  { id: "2", name: "Lagos", address: "Nigeria" },
];

const SPRING_CONFIG = {
  damping: 24,
  stiffness: 190,
  mass: 0.8,
};

export default function BottomSheet({
  maxDrag = -300,
  destination,
  onVehicleSelect,
  onSearchPress,
  onLocationPress,
}: BottomSheetProps) {
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();

  const [selectedVehicle, setSelectedVehicle] =
    useState<VehicleType>("Motorbike");

  const MIN_HEIGHT = 175;
  const DEFAULT_HEIGHT = 435;
  const MAX_HEIGHT = Math.min(
    screenHeight - insets.top - 24,
    DEFAULT_HEIGHT + Math.abs(maxDrag)
  );

  const sheetHeight = useSharedValue(DEFAULT_HEIGHT);
  const startHeight = useSharedValue(DEFAULT_HEIGHT);

  const gesture = Gesture.Pan()
    .activeOffsetY([-6, 6])
    .failOffsetX([-20, 20])
    .onStart(() => {
      startHeight.value = sheetHeight.value;
    })
    .onUpdate((event) => {
      const nextHeight = startHeight.value - event.translationY;
      sheetHeight.value = Math.max(
        MIN_HEIGHT,
        Math.min(MAX_HEIGHT, nextHeight)
      );
    })
    .onEnd((event) => {
      const h = sheetHeight.value;
      let snapTarget = DEFAULT_HEIGHT;

      if (event.velocityY > 450 || h < (MIN_HEIGHT + DEFAULT_HEIGHT) / 2) {
        snapTarget = MIN_HEIGHT;
      } else if (
        event.velocityY < -450 ||
        h > (DEFAULT_HEIGHT + MAX_HEIGHT) / 2
      ) {
        snapTarget = MAX_HEIGHT;
      }

      sheetHeight.value = withSpring(snapTarget, SPRING_CONFIG);
    });

  const toggleCollapse = () => {
    const next = sheetHeight.value > MIN_HEIGHT + 40 ? MIN_HEIGHT : DEFAULT_HEIGHT;
    sheetHeight.value = withSpring(next, SPRING_CONFIG);
  };

  const animatedStyle = useAnimatedStyle(() => ({
    height: sheetHeight.value,
  }));

  const selectVehicle = (vehicle: VehicleType) => {
    setSelectedVehicle(vehicle);
    onVehicleSelect?.(vehicle);
  };

  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: "#090D16",
          borderTopLeftRadius: 30,
          borderTopRightRadius: 30,
          borderTopWidth: 1,
          borderTopColor: "#334155",
          paddingHorizontal: 20,
          paddingTop: 10,
          paddingBottom: 6,
          overflow: "hidden",
          elevation: 20,
          shadowColor: "#000",
          shadowOpacity: 0.4,
          shadowRadius: 18,
        },
        animatedStyle,
      ]}
    >
      {/* DRAG HEADER */}
      <GestureDetector gesture={gesture}>
        <View style={{ paddingBottom: 10 }}>
          <TouchableOpacity
            onPress={toggleCollapse}
            activeOpacity={0.8}
            style={{ alignItems: "center", marginBottom: 10 }}
          >
            <View
              style={{
                width: 64,
                height: 5,
                borderRadius: 10,
                backgroundColor: "#64748B",
                marginBottom: 4,
              }}
            />
            <Text style={{ color: "#94A3B8", fontSize: 10, fontWeight: "600" }}>
              Drag up or down • Tap handle to toggle map view
            </Text>
          </TouchableOpacity>

          <View className="flex-row items-center justify-between">
            <View>
              <Text className="text-white text-xl font-bold">
                Ready, set, ride.
              </Text>
              <Text className="text-slate-400 text-xs mt-0.5">
                {selectedVehicle} • Choose delivery route
              </Text>
            </View>

            <View className="bg-slate-800 rounded-full px-3 py-1.5 flex-row items-center">
              <View className="w-2 h-2 rounded-full bg-emerald-500 mr-2" />
              <Text className="text-white text-xs font-semibold">
                Available
              </Text>
            </View>
          </View>
        </View>
      </GestureDetector>

      {/* SCROLLABLE CONTENT */}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 12 }}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
      >
        {/* VEHICLE CARDS */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingVertical: 4 }}
          style={{ marginBottom: 14 }}
        >
          {VEHICLES.map((vehicle) => {
            const isSelected = selectedVehicle === vehicle.name;

            return (
              <TouchableOpacity
                key={vehicle.name}
                onPress={() => selectVehicle(vehicle.name)}
                activeOpacity={0.85}
                style={{
                  width: 112,
                  minHeight: 124,
                  marginRight: 10,
                  borderRadius: 18,
                  padding: 10,
                  backgroundColor: isSelected ? "#271624" : "#1E293B",
                  borderWidth: isSelected ? 2 : 1,
                  borderColor: isSelected ? "#E11D48" : "#334155",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                {isSelected && (
                  <View
                    style={{
                      position: "absolute",
                      top: 7,
                      right: 7,
                    }}
                  >
                    <Ionicons
                      name="checkmark-circle"
                      size={17}
                      color="#E11D48"
                    />
                  </View>
                )}

                <Image
                  source={vehicle.image}
                  style={{ width: 64, height: 56 }}
                  resizeMode="contain"
                />

                <Text className="text-white text-sm font-bold">
                  {vehicle.name}
                </Text>

                <Text className="text-slate-400 text-[10px] text-center">
                  {vehicle.subtitle}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* DESTINATION SEARCH CTA */}
        <TouchableOpacity
          onPress={onSearchPress}
          activeOpacity={0.9}
          className="flex-row items-center rounded-2xl px-4 py-3.5 mb-4 shadow-lg"
          style={{
            backgroundColor: "#161D31",
            borderWidth: 2,
            borderColor: "#FF2D55",
            minHeight: 64,
            shadowColor: "#E11D48",
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.3,
            shadowRadius: 8,
            elevation: 8,
          }}
        >
          <View
            className="items-center justify-center shadow-md"
            style={{
              width: 42,
              height: 42,
              borderRadius: 14,
              backgroundColor: "#E11D48",
            }}
          >
            <Ionicons name="search" size={22} color="#FFFFFF" />
          </View>

          <View className="flex-1 ml-3">
            <Text
              className="text-white text-base font-extrabold tracking-wide"
              numberOfLines={1}
            >
              {destination || "Where to?"}
            </Text>
            <Text className="text-rose-300 text-xs font-medium mt-0.5">
              Tap to set destination & route
            </Text>
          </View>

          <View className="w-8 h-8 rounded-full bg-rose-500/20 items-center justify-center mr-1">
            <Ionicons name="arrow-forward" size={18} color="#FF2D55" />
          </View>
        </TouchableOpacity>

        {/* RECENT LOCATIONS */}
        <View className="flex-row justify-between items-center mb-2.5">
          <Text className="text-white font-bold text-sm">
            Recent locations
          </Text>
          <Ionicons name="time-outline" size={18} color="#94A3B8" />
        </View>

        {RECENT_LOCATIONS.map((location) => (
          <TouchableOpacity
            key={location.id}
            onPress={() => onLocationPress?.(location.name)}
            activeOpacity={0.8}
            className="flex-row items-center py-2.5 border-b border-slate-800"
          >
            <View className="w-9 h-9 rounded-xl bg-slate-800 items-center justify-center">
              <Ionicons name="location-outline" size={18} color="#E11D48" />
            </View>

            <View className="flex-1 ml-3">
              <Text className="text-white font-semibold text-sm">
                {location.name}
              </Text>
              <Text className="text-slate-400 text-xs mt-0.5">
                {location.address}
              </Text>
            </View>

            <Ionicons name="chevron-forward" size={18} color="#64748B" />
          </TouchableOpacity>
        ))}
      </ScrollView>
    </Animated.View>
  );
}
