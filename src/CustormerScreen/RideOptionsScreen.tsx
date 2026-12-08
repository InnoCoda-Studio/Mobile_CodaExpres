import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Image,
  ScrollView,
  StyleSheet,
  Animated,
  PanResponder,
  Dimensions,
} from "react-native";

import Mapbox from "@rnmapbox/maps";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Place } from "./RouteSearchScreen";

export type DjangoVehicleType = "BICYCLE" | "MOTORCYCLE" | "CAR";

export type RideOption = {
  id: string;
  vehicleType: DjangoVehicleType;
  required_vehicle: DjangoVehicleType;
  name: string;
  category: string;
  eta: string;
  price: string;
  numericPrice: number;
  distance?: string;
  distanceKm?: number;
  duration?: string;
  durationMin?: number;
  paymentMethod?: string;
  badge?: string;
  image: any;
};

const SCREEN_HEIGHT = Dimensions.get("window").height;
const SHEET_COLLAPSED_OFFSET = Math.round(SCREEN_HEIGHT * 0.42);

const PICKUP_PREPARATION_MIN = 5;

const VEHICLE_SPEED_FACTOR: Record<DjangoVehicleType, number> = {
  MOTORCYCLE: 0.85,
  BICYCLE: 1.45,
  CAR: 1.0,
};

const VEHICLE_PRICING: Record<DjangoVehicleType, { base: number; perKm: number }> = {
  BICYCLE: { base: 1000, perKm: 150 },
  MOTORCYCLE: { base: 1500, perKm: 250 },
  CAR: { base: 3500, perKm: 600 },
};

const getMinutes = (value: string): number => {
  const minutes = Number.parseInt(value, 10);
  return Number.isFinite(minutes) ? minutes : 0;
};

interface RideOptionsProps {
  route: {
    pickup: Place;
    dropoff: Place;
  };
  initialVehicleType?: DjangoVehicleType;
  onSelectVehicle?: (vehicleType: DjangoVehicleType, option: RideOption) => void;
  onBack: () => void;
  onConfirm: (option: RideOption) => void;
}

const BASE_RIDE_OPTIONS: Omit<
  RideOption,
  "price" | "numericPrice" | "required_vehicle"
>[] = [
  {
    id: "1",
    vehicleType: "MOTORCYCLE",
    name: "Motorbike Express",
    category: "Fast delivery • 1-2 parcels",
    eta: "10 min",
    badge: "FASTER",
    image: require("../../assets/bike-man-on-rider.png"),
  },
  {
    id: "2",
    vehicleType: "BICYCLE",
    name: "Bicycle Courier",
    category: "Eco-friendly • Small items",
    eta: "25 min",
    image: require("../../assets/bisycle_move.png"),
  },
  {
    id: "3",
    vehicleType: "CAR",
    name: "Coda Van / Car",
    category: "Large packages • Bulk cargo",
    eta: "15 min",
    badge: "HEAVY DUTY",
    image: require("../../assets/car.png"),
  },
];

const MAPBOX_TOKEN =
  process.env.EXPO_PUBLIC_MAPBOX_TOKEN ||
  "pk.eyJ1IjoiaW5ub2NvZGEiLCJhIjoiY212ZjE3NXBnMDBndTJ5cjI2bnkzejg1eiJ9.qbPEK--lMHUSft-0yMqRsg";

export default function RideOptionsScreen({
  route,
  initialVehicleType = "MOTORCYCLE",
  onSelectVehicle,
  onBack,
  onConfirm,
}: RideOptionsProps) {
  const insets = useSafeAreaInsets();
  const [selectedVehicle, setSelectedVehicle] =
    useState<DjangoVehicleType>(initialVehicleType);
  const [paymentMethod, setPaymentMethod] = useState<"Cash" | "Wallet">("Cash");
  const [isSheetCollapsed, setIsSheetCollapsed] = useState(false);

  const pickupCoords = route.pickup.coordinates;
  const dropoffCoords = route.dropoff.coordinates;

  const [routeGeometry, setRouteGeometry] = useState<any>(null);
  const [distanceKm, setDistanceKm] = useState<number | null>(null);
  const [durationMin, setDurationMin] = useState<number | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  const sheetTranslateY = useRef(new Animated.Value(0)).current;
  const currentTranslateRef = useRef(0);

  useEffect(() => {
    const id = sheetTranslateY.addListener(({ value }) => {
      currentTranslateRef.current = value;
    });
    return () => sheetTranslateY.removeListener(id);
  }, [sheetTranslateY]);

  const animateSheet = useCallback(
    (collapse: boolean) => {
      setIsSheetCollapsed(collapse);
      Animated.spring(sheetTranslateY, {
        toValue: collapse ? SHEET_COLLAPSED_OFFSET : 0,
        useNativeDriver: true,
        damping: 22,
        stiffness: 220,
      }).start();
    },
    [sheetTranslateY]
  );

  const dragStartOffset = useRef(0);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, gestureState) =>
          Math.abs(gestureState.dy) > 6,
        onPanResponderGrant: () => {
          dragStartOffset.current = currentTranslateRef.current;
        },
        onPanResponderMove: (_, gestureState) => {
          const nextY = Math.max(
            0,
            Math.min(
              SHEET_COLLAPSED_OFFSET,
              dragStartOffset.current + gestureState.dy
            )
          );
          sheetTranslateY.setValue(nextY);
        },
        onPanResponderRelease: (_, gestureState) => {
          if (gestureState.vy > 0.45 || gestureState.dy > 55) {
            animateSheet(true);
          } else if (gestureState.vy < -0.45 || gestureState.dy < -55) {
            animateSheet(false);
          } else {
            animateSheet(
              currentTranslateRef.current > SHEET_COLLAPSED_OFFSET / 2
            );
          }
        },
      }),
    [animateSheet, sheetTranslateY]
  );

  const rideOptions: RideOption[] = useMemo(() => {
    const effectiveKm = distanceKm ?? 4.0;
    const distanceLabel =
      distanceKm !== null ? `${distanceKm.toFixed(1)} km` : "4.0 km";
    const durationLabel =
      durationMin !== null ? `${Math.ceil(durationMin)} min` : undefined;

    return BASE_RIDE_OPTIONS.map((opt) => {
      const rate = VEHICLE_PRICING[opt.vehicleType];
      const rawAmount =
        Math.round((rate.base + effectiveKm * rate.perKm) / 50) * 50;

      return {
        ...opt,
        required_vehicle: opt.vehicleType,
        numericPrice: rawAmount,
        price: `₦${rawAmount.toLocaleString()}`,
        distance: distanceLabel,
        distanceKm: Number(effectiveKm.toFixed(2)),
        duration: durationLabel,
        durationMin: durationMin !== null ? Math.ceil(durationMin) : undefined,
        paymentMethod,
      };
    });
  }, [distanceKm, durationMin, paymentMethod]);

  const selectedOption =
    rideOptions.find((opt) => opt.vehicleType === selectedVehicle) ??
    rideOptions[0];

  const handleSelectOption = (option: RideOption) => {
    if (isConfirming) return;
    setSelectedVehicle(option.vehicleType);
    onSelectVehicle?.(option.vehicleType, option);
  };

  const hasValidCoordinates =
    Array.isArray(pickupCoords) &&
    pickupCoords.length === 2 &&
    pickupCoords.every(Number.isFinite) &&
    Array.isArray(dropoffCoords) &&
    dropoffCoords.length === 2 &&
    dropoffCoords.every(Number.isFinite);

  const centerCoords = useMemo<[number, number]>(() => {
    if (hasValidCoordinates) {
      return [
        (pickupCoords![0] + dropoffCoords![0]) / 2,
        (pickupCoords![1] + dropoffCoords![1]) / 2,
      ];
    }
    return pickupCoords ?? dropoffCoords ?? [3.505, 6.4698];
  }, [hasValidCoordinates, pickupCoords, dropoffCoords]);

  const confirmationLocked = useRef(false);
  const [isConfirming, setIsConfirming] = useState(false);

  const canConfirm =
    !routeLoading &&
    !routeError &&
    hasValidCoordinates &&
    !!routeGeometry &&
    !!selectedOption &&
    !isConfirming;

  const handleVehicleConfirm = () => {
    if (!canConfirm || confirmationLocked.current) return;

    confirmationLocked.current = true;
    setIsConfirming(true);

    try {
      const payload: RideOption = {
        ...selectedOption,
        vehicleType: selectedVehicle,
        required_vehicle: selectedVehicle,
        paymentMethod,
      };
      onConfirm(payload);
    } catch (error) {
      console.error("Vehicle confirmation failed:", error);
    } finally {
      setTimeout(() => {
        confirmationLocked.current = false;
        setIsConfirming(false);
      }, 600);
    }
  };

  const [estimateBaseTime] = useState(() => Date.now());
  const pickupEtaMin = getMinutes(selectedOption.eta);

  const travelEtaMin =
    durationMin !== null
      ? Math.max(
          1,
          Math.ceil(
            durationMin * (VEHICLE_SPEED_FACTOR[selectedOption.vehicleType] ?? 1)
          )
        )
      : null;

  const deliveryEtaMin =
    travelEtaMin !== null
      ? pickupEtaMin + PICKUP_PREPARATION_MIN + travelEtaMin
      : null;

  const pickupArrivalTime = new Date(
    estimateBaseTime + pickupEtaMin * 60_000
  ).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });

  const deliveryArrivalTime =
    deliveryEtaMin !== null
      ? new Date(
          estimateBaseTime + deliveryEtaMin * 60_000
        ).toLocaleTimeString(undefined, {
          hour: "numeric",
          minute: "2-digit",
          hour12: true,
        })
      : null;

  useEffect(() => {
    if (!hasValidCoordinates || !MAPBOX_TOKEN) {
      setRouteError("Select valid pickup and dropoff locations.");
      setRouteLoading(false);
      return;
    }

    const controller = new AbortController();

    const fetchDrivingRoute = async () => {
      setRouteLoading(true);
      setRouteError(null);

      try {
        const coordinates =
          `${pickupCoords![0]},${pickupCoords![1]};` +
          `${dropoffCoords![0]},${dropoffCoords![1]}`;

        const url =
          `https://api.mapbox.com/directions/v5/mapbox/driving/${coordinates}` +
          `?geometries=geojson&overview=full&access_token=${encodeURIComponent(
            MAPBOX_TOKEN
          )}`;

        const response = await fetch(url, { signal: controller.signal });
        const data = await response.json();

        if (!response.ok || data.code !== "Ok" || !data.routes?.length) {
          throw new Error(data.message || "No driving route found.");
        }

        const bestRoute = data.routes[0];
        setRouteGeometry(bestRoute.geometry);
        setDistanceKm(bestRoute.distance / 1000);
        setDurationMin(bestRoute.duration / 60);
      } catch (error: any) {
        if (!controller.signal.aborted) {
          console.error("Mapbox directions error:", error);
          setRouteError(error.message || "Unable to calculate route.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setRouteLoading(false);
        }
      }
    };

    fetchDrivingRoute();
    return () => controller.abort();
  }, [hasValidCoordinates, pickupCoords, dropoffCoords]);

  return (
    <View style={{ flex: 1, backgroundColor: "#06090F" }}>
    
     {/* FULL-BLEED MAP BACKGROUND (zIndex: 0) */}
      <View
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: "#0B101D",
          zIndex: 0,
        }}
      >
        {MAPBOX_TOKEN ? (
          <Mapbox.MapView
            style={{ width: "100%", height: "100%" }}
            styleURL={Mapbox.StyleURL.Dark}
            scaleBarEnabled={false}
            logoEnabled={false}
            attributionEnabled={false}
          >
            <Mapbox.Camera
              centerCoordinate={centerCoords}
              zoomLevel={isSheetCollapsed ? 12.5 : 11.8}
              animationMode="flyTo"
              animationDuration={700}
            />

            {routeGeometry && (
              <Mapbox.ShapeSource
                id="realDrivingRoute"
                shape={{
                  type: "Feature",
                  properties: {},
                  geometry: routeGeometry,
                }}
              >
                <Mapbox.LineLayer
                  id="realDrivingRouteLine"
                  style={{
                    lineColor: "#10B981",
                    lineWidth: 5,
                    lineCap: "round",
                    lineJoin: "round",
                  }}
                />
              </Mapbox.ShapeSource>
            )}

            {hasValidCoordinates && (
              <>
                <Mapbox.MarkerView id="pickupMarker" coordinate={pickupCoords!}>
                  <View className="items-center">
                    <View className="rounded-full bg-emerald-500 px-3 py-1">
                      <Text style={styles.badgeText}>Pickup</Text>
                    </View>
                    <View className="mt-1 h-4 w-4 rounded-full border-2 border-white bg-emerald-500" />
                  </View>
                </Mapbox.MarkerView>

                {dropoffCoords && (
                  <Mapbox.MarkerView
                    id="dropoffMarker"
                    coordinate={dropoffCoords!}
                    anchor={{ x: 0.5, y: 0.5 }}
                  >
                    <View className="items-center justify-center">
                      <Image
                        source={require("../../assets/location.png")}
                        style={{ width: 55, height: 55 }}
                        resizeMode="contain"
                      />
                      <Text style={styles.dropoffLabel} numberOfLines={1}>
                        {route.dropoff.name}
                      </Text>
                    </View>
                  </Mapbox.MarkerView>
                )}
              </>
            )}
          </Mapbox.MapView>
        ) : (
          <View className="flex-1 items-center justify-center">
            <Text className="text-xs text-slate-400">Mapbox Token Missing</Text>
          </View>
        )}
      </View>


      {/* TOP ROUTE SUMMARY BAR */}
      <View
        style={{ paddingTop: Math.max(insets.top, 12) }}
        className="z-10 flex-row items-center justify-between border-b border-slate-800/90 bg-[#06090F]/95 px-5 pb-3"
      >
        <TouchableOpacity
          onPress={onBack}
          className="h-11 w-11 items-center justify-center rounded-2xl border border-slate-700 bg-slate-900"
          activeOpacity={0.8}
        >
          <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
        </TouchableOpacity>

        <View className="mx-3 flex-1 rounded-2xl border border-slate-800 bg-slate-900 px-4 py-2.5">
          <Text style={styles.headerRouteText} numberOfLines={1}>
            {route.pickup.name} → {route.dropoff.name}
          </Text>
        </View>
      </View>

      {/* ETA BADGE */}
      <View
        className="z-10 flex-row items-center justify-between px-4 pt-3"
        pointerEvents="box-none"
      >
        <View className="flex-row items-center rounded-2xl border border-slate-800 bg-slate-900/95 px-3.5 py-2">
          <View className="mr-2.5 h-2.5 w-2.5 rounded-full bg-emerald-500" />
          <Text style={styles.etaBadgeText}>
            {routeLoading
              ? "Calculating route..."
              : routeError
              ? routeError
              : distanceKm !== null && durationMin !== null
              ? `${distanceKm.toFixed(1)} km • ${Math.ceil(durationMin)} min drive`
              : "Route unavailable"}
          </Text>
        </View>

        <TouchableOpacity
          onPress={() => animateSheet(!isSheetCollapsed)}
          className="flex-row items-center gap-1.5 rounded-2xl border border-slate-700 bg-slate-900/95 px-3 py-2"
          activeOpacity={0.85}
        >
          <Ionicons
            name={isSheetCollapsed ? "list" : "map"}
            size={15}
            color="#34D399"
          />
          <Text className="text-xs font-bold text-white">
            {isSheetCollapsed ? "Options" : "Full Map"}
          </Text>
        </TouchableOpacity>
      </View>

      {/* FLOATING DRAGGABLE BOTTOM SHEET OVER MAP */}
      <Animated.View
        style={[
          styles.bottomSheet,
          {
            paddingBottom: Math.max(insets.bottom + 12, 20),
            transform: [{ translateY: sheetTranslateY }],
          },
        ]}
      >
        {/* DRAG HANDLE AREA */}
        <View {...panResponder.panHandlers} className="pb-3 pt-1">
          <TouchableOpacity
            onPress={() => animateSheet(!isSheetCollapsed)}
            activeOpacity={0.8}
            className="items-center"
          >
            <View
              style={{
                width: 52,
                height: 5,
                borderRadius: 10,
                backgroundColor: "#64748B",
                marginBottom: 8,
              }}
            />
            <View className="flex-row items-center gap-1.5">
              <Ionicons
                name={isSheetCollapsed ? "chevron-up" : "chevron-down"}
                size={14}
                color="#94A3B8"
              />
              <Text className="text-[11px] font-semibold text-slate-400">
                {isSheetCollapsed
                  ? `${selectedOption.name} • ${selectedOption.price} (Tap or swipe up)`
                  : "Swipe down to see full map"}
              </Text>
            </View>
          </TouchableOpacity>
        </View>

        <View className="mb-4">
          <View className="mb-3 flex-row items-center justify-between">
            <Text style={styles.sectionTitle}>Estimated delivery times</Text>
            <View className="rounded-lg bg-emerald-500/10 px-2.5 py-1">
              <Text style={styles.estimatedTag}>ESTIMATED</Text>
            </View>
          </View>

          <View className="flex-row gap-3">
            <View className="flex-1 rounded-2xl border border-emerald-500/20 bg-[#111B2A] p-3">
              <View className="mb-2 flex-row items-center">
                <Ionicons name="location-outline" size={16} color="#10B981" />
                <Text style={styles.timeLabel}>Rider pickup</Text>
              </View>
              <Text style={styles.timeValue}>{pickupEtaMin} min</Text>
              <Text style={styles.timeSub}>Around {pickupArrivalTime}</Text>
            </View>

            <View className="flex-1 rounded-2xl border border-rose-500/20 bg-[#111B2A] p-3">
              <View className="mb-2 flex-row items-center">
                <Ionicons name="flag-outline" size={16} color="#E11D48" />
                <Text style={styles.timeLabel}>Delivery</Text>
              </View>
              <Text style={styles.timeValue}>
                {deliveryEtaMin !== null ? `${deliveryEtaMin} min` : "--"}
              </Text>
              <Text style={styles.timeSubRed}>
                {deliveryArrivalTime
                  ? `Around ${deliveryArrivalTime}`
                  : "Calculating..."}
              </Text>
            </View>
          </View>
        </View>

        {/* VEHICLE LIST */}
        <ScrollView
          style={{ maxHeight: 230 }}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 10 }}
        >
          {rideOptions.map((option) => {
            const isSelected = selectedVehicle === option.vehicleType;

            return (
              <TouchableOpacity
                key={option.id}
                onPress={() => handleSelectOption(option)}
                activeOpacity={0.85}
                style={[
                  styles.vehicleCard,
                  isSelected
                    ? styles.vehicleCardSelected
                    : styles.vehicleCardNormal,
                ]}
              >
                <View className="flex-1 flex-row items-center">
                  <Image
                    source={option.image}
                    style={{ width: 64, height: 48 }}
                    resizeMode="contain"
                  />
                  <View className="ml-4 flex-1">
                    <View className="flex-row items-center">
                      <Text style={styles.vehicleName}>{option.name}</Text>
                      {option.badge && (
                        <View className="ml-2 rounded-md bg-emerald-500/20 px-2 py-0.5">
                          <Text style={styles.badgeLabel}>{option.badge}</Text>
                        </View>
                      )}
                    </View>
                    <Text style={styles.vehicleCategory}>
                      {option.category}
                    </Text>
                  </View>
                </View>

                <View className="items-end">
                  <Text style={styles.vehiclePrice}>{option.price}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* CONFIRM BUTTON */}
        <View className="mt-2 flex-row items-center justify-between border-t border-slate-800 pt-3">
          <TouchableOpacity
            onPress={() =>
              setPaymentMethod((prev) => (prev === "Cash" ? "Wallet" : "Cash"))
            }
            className="mr-3 flex-row items-center rounded-2xl border border-slate-800 bg-slate-900 px-4 py-3.5"
            activeOpacity={0.8}
          >
            <Ionicons
              name="wallet-outline"
              size={18}
              color="#10B981"
              style={{ marginRight: 6 }}
            />
            <Text style={styles.walletText}>{paymentMethod}</Text>
            <Ionicons
              name="swap-horizontal"
              size={14}
              color="#94A3B8"
              style={{ marginLeft: 6 }}
            />
          </TouchableOpacity>

          <TouchableOpacity
            disabled={!canConfirm}
            onPress={handleVehicleConfirm}
            activeOpacity={0.85}
            style={[
              styles.confirmButton,
              !canConfirm && styles.confirmButtonDisabled,
            ]}
          >
            <Text style={styles.confirmButtonText}>
              {isConfirming
                ? "Please wait..."
                : routeLoading
                ? "Calculating route..."
                : routeError
                ? "Route unavailable"
                : `Select ${selectedOption.name}`}
            </Text>

            {!isConfirming && canConfirm && (
              <Ionicons
                name="arrow-forward"
                size={18}
                color="#FFFFFF"
                style={{ marginLeft: 8 }}
              />
            )}
          </TouchableOpacity>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  bottomSheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "#090D16",
    borderTopWidth: 1,
    borderTopColor: "#1E293B",
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingHorizontal: 20,
    paddingTop: 12,
    zIndex: 20,
  },
  headerRouteText: { color: "#FFFFFF", fontSize: 13, fontWeight: "600" },
  badgeText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
  dropoffLabel: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "700",
    marginTop: 4,
    backgroundColor: "#090D16",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  etaBadgeText: { color: "#E2E8F0", fontSize: 12, fontWeight: "600" },
  sectionTitle: { color: "#FFFFFF", fontSize: 16, fontWeight: "700" },
  estimatedTag: { color: "#34D399", fontSize: 10, fontWeight: "700" },
  timeLabel: { color: "#94A3B8", fontSize: 12, marginLeft: 6 },
  timeValue: { color: "#FFFFFF", fontSize: 18, fontWeight: "800", marginTop: 2 },
  timeSub: { color: "#34D399", fontSize: 12, marginTop: 2, fontWeight: "600" },
  timeSubRed: { color: "#F43F5E", fontSize: 12, marginTop: 2, fontWeight: "600" },
  vehicleCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 16,
    marginBottom: 12,
    borderRadius: 16,
    borderWidth: 2,
  },
  vehicleCardSelected: { backgroundColor: "#161D31", borderColor: "#E11D48" },
  vehicleCardNormal: {
    backgroundColor: "rgba(15, 23, 42, 0.8)",
    borderColor: "#1E293B",
  },
  vehicleName: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
  badgeLabel: {
    color: "#34D399",
    fontSize: 9,
    fontWeight: "800",
    textTransform: "uppercase",
  },
  vehicleCategory: { color: "#94A3B8", fontSize: 12, marginTop: 2 },
  vehiclePrice: { color: "#FFFFFF", fontSize: 17, fontWeight: "900" },
  walletText: { color: "#FFFFFF", fontWeight: "700", fontSize: 14 },
  confirmButton: {
    flex: 1,
    backgroundColor: "#E11D48",
    borderRadius: 16,
    paddingVertical: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  confirmButtonDisabled: { backgroundColor: "#334155", opacity: 0.6 },
  confirmButtonText: { color: "#FFFFFF", fontWeight: "800", fontSize: 15 },
});
