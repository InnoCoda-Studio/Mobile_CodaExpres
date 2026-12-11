import React, {
  useMemo,
  useState,
  useEffect,
  useRef,
  useCallback,
} from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Image,
  ImageSourcePropType,
  Animated,
  PanResponder,
  Dimensions,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Mapbox from "@rnmapbox/maps";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { RideOption, DjangoVehicleType } from "./RideOptionsScreen";
import type { Place } from "./RouteSearchScreen";

export type DeliveryRoute = {
  pickup: Place;
  dropoff: Place;
};

type Props = {
  route: DeliveryRoute;
  vehicle: RideOption;
  onBack: () => void;
  onEditLocations: () => void;
  onChangeVehicle?: () => void;
  onConfirm: (details: {
    pickupContactName: string;
    pickupContactPhone: string;
    dropoffContactName: string;
    dropoffContactPhone: string;
    packageType: string;
    descriptions: string;
    finalPrice: string;
    numericPrice: number;
    vehicleId: string;
    vehicleName: string;
    vehicleType: DjangoVehicleType;
    required_vehicle: DjangoVehicleType;
    distanceKm: number | null;
    durationMin: number | null;
  }) => void | Promise<void>;
};

type Coordinates = [number, number];

type RouteGeometry = {
  type: "LineString";
  coordinates: Coordinates[];
};

const MAPBOX_TOKEN = process.env.EXPO_PUBLIC_MAPBOX_TOKEN;
const PROFILE_CACHE_KEY = "coda_cached_user_profile";
const MAX_BICYCLE_DISTANCE_KM = 8.0;
const SCREEN_HEIGHT = Dimensions.get("window").height;
const SHEET_COLLAPSED_OFFSET = Math.round(SCREEN_HEIGHT * 0.46);

const VEHICLE_IMAGES: Record<string, ImageSourcePropType> = {
  bicycle: require("../../assets/bisycle_move.png"),
  motorcycle: require("../../assets/bike-man-on-rider.png"),
  bike: require("../../assets/bike-man-on-rider.png"),
  car: require("../../assets/car.png"),
  van: require("../../assets/car.png"),
};

const resolveDjangoVehicleType = (vehicle: RideOption): DjangoVehicleType => {
  if (
    vehicle.vehicleType === "BICYCLE" ||
    vehicle.vehicleType === "MOTORCYCLE" ||
    vehicle.vehicleType === "CAR"
  ) {
    return vehicle.vehicleType;
  }
  if (
    vehicle.required_vehicle === "BICYCLE" ||
    vehicle.required_vehicle === "MOTORCYCLE" ||
    vehicle.required_vehicle === "CAR"
  ) {
    return vehicle.required_vehicle;
  }
  const key = `${vehicle.id || ""} ${vehicle.name || ""}`.toLowerCase();
  if (key.includes("bicycle") || key.includes("pedal") || vehicle.id === "2") {
    return "BICYCLE";
  }
  if (
    key.includes("car") ||
    key.includes("van") ||
    key.includes("sedan") ||
    vehicle.id === "3"
  ) {
    return "CAR";
  }
  return "MOTORCYCLE";
};

const getVehicleImage = (vehicle: RideOption): ImageSourcePropType => {
  const type = resolveDjangoVehicleType(vehicle);
  if (type === "BICYCLE") return VEHICLE_IMAGES.bicycle;
  if (type === "CAR") return VEHICLE_IMAGES.car;
  return VEHICLE_IMAGES.motorcycle;
};

const isValidCoordinates = (value: unknown): value is Coordinates => {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((n) => typeof n === "number" && Number.isFinite(n)) &&
    Math.abs(value[0]) <= 180 &&
    Math.abs(value[1]) <= 90
  );
};

export default function DeliveryReviewScreen({
  route,
  vehicle,
  onBack,
  onEditLocations,
  onChangeVehicle,
  onConfirm,
}: Props) {
  const insets = useSafeAreaInsets();

  const cameraRef = useRef<Mapbox.Camera>(null);
  const confirmationLocked = useRef(false);
  const mounted = useRef(true);

  const [busy, setBusy] = useState(false);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [isSheetCollapsed, setIsSheetCollapsed] = useState(false);
  const isCollapsedRef = useRef(false);

  const [routeGeometry, setRouteGeometry] = useState<RouteGeometry | null>(null);
  const [distanceKm, setDistanceKm] = useState<number | null>(null);
  const [durationMin, setDurationMin] = useState<number | null>(null);

  const [pickupContactName, setPickupContactName] = useState("");
  const [pickupContactPhone, setPickupContactPhone] = useState("");
  const [dropoffContactName, setDropoffContactName] = useState("");
  const [dropoffContactPhone, setDropoffContactPhone] = useState("");
  const [packageType, setPackageType] = useState("Standard Parcel");
  const [descriptions, setDescriptions] = useState("");

  const resolvedVehicleType = useMemo(
    () => resolveDjangoVehicleType(vehicle),
    [vehicle]
  );

  const pickup = route.pickup.coordinates;
  const dropoff = route.dropoff.coordinates;

  const validPickup = isValidCoordinates(pickup);
  const validDropoff = isValidCoordinates(dropoff);
  const good = validPickup && validDropoff;

  const sheetTranslateY = useRef(new Animated.Value(0)).current;
  const currentTranslateRef = useRef(0);
  const dragStartOffset = useRef(0);

  useEffect(() => {
    const id = sheetTranslateY.addListener(({ value }) => {
      currentTranslateRef.current = value;
    });
    return () => sheetTranslateY.removeListener(id);
  }, [sheetTranslateY]);

  const animateSheet = useCallback(
    (collapse: boolean) => {
      isCollapsedRef.current = collapse;
      setIsSheetCollapsed(collapse);
      Animated.spring(sheetTranslateY, {
        toValue: collapse ? SHEET_COLLAPSED_OFFSET : 0,
        useNativeDriver: true,
        damping: 22,
        stiffness: 220,
      }).start();

      if (cameraRef.current && good) {
        cameraRef.current.fitBounds(
          [Math.max(pickup[0], dropoff[0]), Math.max(pickup[1], dropoff[1])],
          [Math.min(pickup[0], dropoff[0]), Math.min(pickup[1], dropoff[1])],
          [110, 60, collapse ? 160 : 350, 60],
          450
        );
      }
    },
    [sheetTranslateY, good, pickup, dropoff]
  );

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 4,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          sheetTranslateY.stopAnimation((val) => {
            dragStartOffset.current = val;
          });
        },
        onPanResponderMove: (_, g) => {
          const nextY = Math.max(
            0,
            Math.min(SHEET_COLLAPSED_OFFSET, dragStartOffset.current + g.dy)
          );
          sheetTranslateY.setValue(nextY);
        },
        onPanResponderRelease: (_, g) => {
          if (Math.abs(g.dy) < 6 && Math.abs(g.dx) < 6) {
            animateSheet(!isCollapsedRef.current);
            return;
          }
          if (g.vy > 0.35 || g.dy > 45) {
            animateSheet(true);
          } else if (g.vy < -0.35 || g.dy < -45) {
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

  const isBicycleTooFar = useMemo(() => {
    if (resolvedVehicleType !== "BICYCLE" || distanceKm === null) return false;
    return distanceKm > MAX_BICYCLE_DISTANCE_KM;
  }, [resolvedVehicleType, distanceKm]);

  const numericPrice = useMemo(() => {
    if (typeof vehicle.numericPrice === "number" && vehicle.numericPrice > 0) {
      return vehicle.numericPrice;
    }
    return Number(String(vehicle.price || "0").replace(/[^0-9.]/g, "")) || 0;
  }, [vehicle.numericPrice, vehicle.price]);

  useEffect(() => {
    async function loadUserProfile() {
      try {
        const cachedProfile = await AsyncStorage.getItem(PROFILE_CACHE_KEY);
        const legacyProfile = await AsyncStorage.getItem("@codaexpress_user_profile");
        const storedPhone = await AsyncStorage.getItem("@codaexpress_user_phone");
        const tokenPhone = await AsyncStorage.getItem("phone_number");

        const rawProfile = cachedProfile || legacyProfile;
        if (rawProfile) {
          const parsed = JSON.parse(rawProfile);
          const userObj = parsed?.user ? { ...parsed, ...parsed.user } : parsed;
          const cp = userObj?.customer_profile || {};

          const fullName = `${userObj?.first_name || cp?.first_name || ""} ${
            userObj?.last_name || cp?.last_name || ""
          }`.trim();
          const phone =
            userObj?.phone_number ||
            cp?.phone_number ||
            storedPhone ||
            tokenPhone ||
            "";

          if (fullName) setPickupContactName(fullName);
          if (phone) setPickupContactPhone(phone);
          return;
        }

        if (storedPhone || tokenPhone) {
          setPickupContactPhone(storedPhone || tokenPhone || "");
        }
      } catch (err) {
        console.log("Failed to load user profile from storage:", err);
      }
    }
    loadUserProfile();
  }, []);

  const center = useMemo<Coordinates>(() => {
    if (validPickup && validDropoff) {
      return [(pickup[0] + dropoff[0]) / 2, (pickup[1] + dropoff[1]) / 2];
    }
    if (validPickup) return pickup;
    if (validDropoff) return dropoff;
    return [3.3792, 6.5244];
  }, [validPickup, validDropoff, pickup, dropoff]);

  const bounds = useMemo(() => {
    if (!good) return undefined;

    return {
      ne: [
        Math.max(pickup[0], dropoff[0]),
        Math.max(pickup[1], dropoff[1]),
      ] as Coordinates,
      sw: [
        Math.min(pickup[0], dropoff[0]),
        Math.min(pickup[1], dropoff[1]),
      ] as Coordinates,
      paddingTop: 110,
      paddingBottom: isSheetCollapsed ? 160 : 350,
      paddingLeft: 60,
      paddingRight: 60,
    };
  }, [good, pickup, dropoff, isSheetCollapsed]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!good || !MAPBOX_TOKEN) {
      setRouteGeometry(null);
      setDistanceKm(null);
      setDurationMin(null);
      setRouteLoading(false);
      setRouteError(
        !MAPBOX_TOKEN
          ? "Mapbox access token is missing."
          : "Invalid pickup or drop-off location."
      );
      return;
    }

    const controller = new AbortController();

    const fetchRoute = async () => {
      setRouteLoading(true);
      setRouteError(null);

      try {
        const coordinates = `${pickup[0]},${pickup[1]};${dropoff[0]},${dropoff[1]}`;
        const url =
          "https://api.mapbox.com/directions/v5/mapbox/driving/" +
          coordinates +
          "?geometries=geojson&overview=full&access_token=" +
          encodeURIComponent(MAPBOX_TOKEN);

        const response = await fetch(url, { signal: controller.signal });
        const data = await response.json();

        if (!response.ok || data.code !== "Ok" || !data.routes?.length) {
          throw new Error(data.message || "No driving route found.");
        }

        const bestRoute = data.routes[0];
        if (controller.signal.aborted) return;

        const km = Number((bestRoute.distance / 1000).toFixed(2));
        setRouteGeometry(bestRoute.geometry);
        setDistanceKm(km);
        setDurationMin(Math.ceil(bestRoute.duration / 60));

        if (resolvedVehicleType === "BICYCLE" && km > MAX_BICYCLE_DISTANCE_KM) {
          Alert.alert(
            "Long Distance Detected",
            `This trip is ${km.toFixed(1)} km. Bicycles are limited to trips under ${MAX_BICYCLE_DISTANCE_KM} km. Please switch to a Motorcycle or Car.`,
            [
              {
                text: "Switch Vehicle",
                onPress: () => (onChangeVehicle ? onChangeVehicle() : onBack()),
              },
              { text: "OK", style: "cancel" },
            ]
          );
        }
      } catch (error: any) {
        if (controller.signal.aborted) return;
        setRouteError(error?.message || "Unable to calculate route.");
      } finally {
        if (!controller.signal.aborted) {
          setRouteLoading(false);
        }
      }
    };

    fetchRoute();
    return () => controller.abort();
  }, [good, pickup, dropoff, resolvedVehicleType, onChangeVehicle, onBack]);

  const handleConfirm = async () => {
    if (!good || busy || confirmationLocked.current) return;

    if (isBicycleTooFar) {
      Alert.alert(
        "Bicycle Unavailable for Long Trips",
        `This route is ${distanceKm?.toFixed(1)} km. Please select a Motorcycle or Car to dispatch this delivery.`,
        [
          {
            text: "Choose Motorcycle / Car",
            onPress: () => (onChangeVehicle ? onChangeVehicle() : onBack()),
          },
          { text: "Cancel", style: "cancel" },
        ]
      );
      return;
    }

    if (!pickupContactPhone.trim() || !dropoffContactPhone.trim()) {
      Alert.alert(
        "Missing Information",
        "Please provide phone numbers for both sender and recipient."
      );
      return;
    }

    if (!dropoffContactName.trim()) {
      Alert.alert(
        "Missing Recipient Name",
        "Please enter the recipient's name so the rider knows who to deliver to."
      );
      return;
    }

    confirmationLocked.current = true;
    setBusy(true);

    const payload = {
      pickupContactName: pickupContactName.trim() || "Sender",
      pickupContactPhone: pickupContactPhone.trim(),
      dropoffContactName: dropoffContactName.trim(),
      dropoffContactPhone: dropoffContactPhone.trim(),
      packageType: packageType.trim() || "Standard Parcel",
      descriptions:
        descriptions.trim() || packageType.trim() || "Standard Parcel",
      finalPrice: vehicle.price,
      numericPrice,
      vehicleId: vehicle.id,
      vehicleName: vehicle.name,
      vehicleType: resolvedVehicleType,
      required_vehicle: resolvedVehicleType,
      distanceKm,
      durationMin,
    };

    console.log("Dispatching customer vehicle booking:", payload);

    try {
      await onConfirm(payload);
    } catch (error) {
      Alert.alert(
        "Booking failed",
        "Unable to confirm your delivery. Please try again."
      );
    } finally {
      confirmationLocked.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const handleRecenter = () => {
    if (!cameraRef.current) return;
    if (bounds) {
      cameraRef.current.fitBounds(
        bounds.ne,
        bounds.sw,
        [110, 60, isSheetCollapsed ? 160 : 350, 60],
        600
      );
    } else {
      cameraRef.current.setCamera({
        centerCoordinate: center,
        zoomLevel: 13,
        animationDuration: 600,
      });
    }
  };

  return (
    <View style={styles.root}>
      {/* 1. MAPBOX MAP */}
      <View style={styles.mapContainer}>
        {good ? (
          <Mapbox.MapView
            style={{ flex: 1 }}
            styleURL={Mapbox.StyleURL.Dark}
            scaleBarEnabled={false}
            logoEnabled={false}
            attributionEnabled={false}
          >
            <Mapbox.Camera
              ref={cameraRef}
              defaultSettings={{ centerCoordinate: center, zoomLevel: 13 }}
              bounds={bounds}
            />

            {routeGeometry && (
              <Mapbox.ShapeSource
                id="review-driving-route"
                shape={{ type: "Feature", properties: {}, geometry: routeGeometry }}
              >
                <Mapbox.LineLayer
                  id="review-route-outline"
                  style={{
                    lineColor: isBicycleTooFar ? "#F59E0B" : "#10B981",
                    lineWidth: 6,
                    lineOpacity: 0.9,
                    lineCap: "round",
                    lineJoin: "round",
                  }}
                />
              </Mapbox.ShapeSource>
            )}

            {validPickup && (
              <Mapbox.MarkerView id="review-pickup" coordinate={pickup}>
                <View style={styles.markerCircleGreen}>
                  <Ionicons name="radio-button-on" size={14} color="#FFF" />
                </View>
              </Mapbox.MarkerView>
            )}

            {validDropoff && (
              <Mapbox.MarkerView id="review-dropoff" coordinate={dropoff}>
                <View style={styles.markerCircleRed}>
                  <Ionicons name="location" size={16} color="#FFF" />
                </View>
              </Mapbox.MarkerView>
            )}
          </Mapbox.MapView>
        ) : (
          <View style={styles.mapFallback}>
            <Text style={styles.fallbackText}>
              Select valid locations to preview map
            </Text>
          </View>
        )}
      </View>

      {/* 2. FLOATING HEADER */}
      <View style={[styles.floatingHeader, { top: insets.top + 10 }]}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          activeOpacity={0.8}
        >
          <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
        </TouchableOpacity>

        <View style={styles.routeBadge}>
          <Ionicons name="navigate" size={15} color="#10B981" />
          <Text style={styles.routeBadgeText}>
            {routeLoading
              ? "Calculating route..."
              : distanceKm !== null && durationMin !== null
              ? `${distanceKm.toFixed(1)} km • ${durationMin} mins`
              : "Review Route"}
          </Text>
        </View>

        <TouchableOpacity
          style={styles.recenterButton}
          onPress={handleRecenter}
          activeOpacity={0.8}
        >
          <Ionicons name="locate" size={20} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      {/* 3. DRAGGABLE CONTACT SHEET */}
      <Animated.View
        style={[
          styles.sheetContainer,
          {
            paddingBottom: Math.max(insets.bottom + 10, 16),
            transform: [{ translateY: sheetTranslateY }],
          },
        ]}
      >
        <View {...panResponder.panHandlers} style={styles.dragZone}>
          <View style={styles.handle} />
          <View style={styles.dragHintRow}>
            <Ionicons
              name={isSheetCollapsed ? "chevron-up" : "chevron-down"}
              size={14}
              color="#38BDF8"
            />
            <Text style={styles.dragHint}>
              {isSheetCollapsed
                ? `${vehicle.name} (${resolvedVehicleType}) • ${vehicle.price} — Drag or tap up`
                : "Drag down or tap to inspect route on map"}
            </Text>
          </View>
        </View>

        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={{ flexShrink: 1 }}
        >
          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: 24 }}
          >
            {routeError && (
              <View style={styles.routeErrorBanner}>
                <Ionicons name="alert-circle" size={16} color="#FB7185" />
                <Text style={styles.routeErrorText}>{routeError}</Text>
              </View>
            )}

            {isBicycleTooFar && (
              <TouchableOpacity
                onPress={() => (onChangeVehicle ? onChangeVehicle() : onBack())}
                style={styles.distanceWarningBanner}
                activeOpacity={0.85}
              >
                <Ionicons name="warning" size={18} color="#F59E0B" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.warningTitle}>
                    Route is {distanceKm?.toFixed(1)} km — Too far for Bicycle
                  </Text>
                  <Text style={styles.warningSub}>
                    Tap here to switch to Motorcycle or Car (max{" "}
                    {MAX_BICYCLE_DISTANCE_KM} km).
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color="#F59E0B" />
              </TouchableOpacity>
            )}

            {/* ROUTE CARD */}
            <View style={styles.routeCard}>
              <View style={styles.routeRow}>
                <View style={styles.dotGreen} />
                <Text style={styles.routeText} numberOfLines={1}>
                  {route.pickup.name || route.pickup.address}
                </Text>
                <TouchableOpacity onPress={onEditLocations}>
                  <Ionicons name="pencil" size={14} color="#38BDF8" />
                </TouchableOpacity>
              </View>

              <View style={styles.routeLine} />

              <View style={styles.routeRow}>
                <View style={styles.dotRed} />
                <Text style={styles.routeText} numberOfLines={1}>
                  {route.dropoff.name || route.dropoff.address}
                </Text>
              </View>
            </View>

            {/* INPUT FIELDS */}
            <View style={styles.inputSection}>
              <Text style={styles.sectionTitle}>
                Sender & Recipient Details
              </Text>

              <View style={styles.rowInputs}>
                <View style={[styles.inputGroup, { flex: 1 }]}>
                  <Text style={styles.inputLabel}>Sender Name</Text>
                  <TextInput
                    style={styles.wideInput}
                    placeholder="Sender name"
                    placeholderTextColor="#64748B"
                    value={pickupContactName}
                    onChangeText={setPickupContactName}
                  />
                </View>

                <View style={[styles.inputGroup, { flex: 1 }]}>
                  <Text style={styles.inputLabel}>Sender Phone</Text>
                  <TextInput
                    style={styles.wideInput}
                    placeholder="Sender phone"
                    placeholderTextColor="#64748B"
                    keyboardType="phone-pad"
                    value={pickupContactPhone}
                    onChangeText={setPickupContactPhone}
                  />
                </View>
              </View>

              <View style={styles.rowInputs}>
                <View style={[styles.inputGroup, { flex: 1 }]}>
                  <Text style={styles.inputLabel}>Recipient Name</Text>
                  <TextInput
                    style={styles.wideInput}
                    placeholder="Recipient name"
                    placeholderTextColor="#64748B"
                    value={dropoffContactName}
                    onChangeText={setDropoffContactName}
                  />
                </View>

                <View style={[styles.inputGroup, { flex: 1 }]}>
                  <Text style={styles.inputLabel}>Recipient Phone</Text>
                  <TextInput
                    style={styles.wideInput}
                    placeholder="Recipient phone"
                    placeholderTextColor="#64748B"
                    keyboardType="phone-pad"
                    value={dropoffContactPhone}
                    onChangeText={setDropoffContactPhone}
                  />
                </View>
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Package Type</Text>
                <TextInput
                  style={styles.wideInput}
                  placeholder="e.g. Documents, Electronics, Food, Fragile"
                  placeholderTextColor="#64748B"
                  value={packageType}
                  onChangeText={setPackageType}
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>
                  Delivery Notes / Instructions (Optional)
                </Text>
                <TextInput
                  style={styles.wideInput}
                  placeholder="Gate code, landmark, or handling note for rider"
                  placeholderTextColor="#64748B"
                  value={descriptions}
                  onChangeText={setDescriptions}
                />
              </View>
            </View>

            {/* VEHICLE + CONFIRM ROW */}
            <View style={styles.actionRow}>
              <TouchableOpacity
                onPress={() => (onChangeVehicle ? onChangeVehicle() : onBack())}
                style={[
                  styles.vehicleTile,
                  isBicycleTooFar && { borderColor: "#F59E0B" },
                ]}
                activeOpacity={0.8}
              >
                <Image
                  source={getVehicleImage(vehicle)}
                  style={styles.vehicleThumb}
                  resizeMode="contain"
                />
                <View style={{ marginLeft: 10, flex: 1 }}>
                  <Text style={styles.vehicleName} numberOfLines={1}>
                    {vehicle.name}
                  </Text>
                  <Text style={styles.vehiclePrice}>{vehicle.price}</Text>
                </View>
                <Ionicons name="swap-horizontal" size={14} color="#64748B" />
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleConfirm}
                disabled={!good || busy || isBicycleTooFar}
                activeOpacity={0.85}
                style={[
                  styles.confirmButton,
                  (!good || busy || isBicycleTooFar) && { opacity: 0.45 },
                ]}
              >
                {busy ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <>
                    <Text style={styles.confirmText}>
                      {isBicycleTooFar ? "Switch Vehicle" : "Dispatch Rider"}
                    </Text>
                    <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
                  </>
                )}
              </TouchableOpacity>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#06090F",
  },
  mapContainer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "#0B101D",
    zIndex: 0,
  },
  floatingHeader: {
    position: "absolute",
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    zIndex: 10,
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(15, 23, 42, 0.9)",
    borderWidth: 1,
    borderColor: "#1E293B",
    alignItems: "center",
    justifyContent: "center",
  },
  routeBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(15, 23, 42, 0.9)",
    borderWidth: 1,
    borderColor: "#1E293B",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 22,
    gap: 8,
  },
  routeBadgeText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
  },
  recenterButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(15, 23, 42, 0.9)",
    borderWidth: 1,
    borderColor: "#1E293B",
    alignItems: "center",
    justifyContent: "center",
  },
  markerCircleGreen: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#10B981",
    borderWidth: 2,
    borderColor: "#FFF",
    alignItems: "center",
    justifyContent: "center",
  },
  markerCircleRed: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#E11D48",
    borderWidth: 2,
    borderColor: "#FFF",
    alignItems: "center",
    justifyContent: "center",
  },
  mapFallback: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  fallbackText: {
    color: "#64748B",
    fontSize: 13,
  },
  sheetContainer: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "#090D16",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderColor: "#1E293B",
    paddingHorizontal: 18,
    paddingTop: 6,
    maxHeight: "76%",
    elevation: 16,
    zIndex: 20,
  },
  dragZone: {
    alignItems: "center",
    paddingVertical: 10,
  },
  handle: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: "#64748B",
    marginBottom: 6,
  },
  dragHintRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  dragHint: {
    color: "#94A3B8",
    fontSize: 11,
    fontWeight: "600",
  },
  routeErrorBanner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(225, 29, 72, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(225, 29, 72, 0.4)",
    borderRadius: 14,
    padding: 10,
    marginBottom: 10,
    gap: 8,
  },
  routeErrorText: {
    color: "#FDA4AF",
    fontSize: 12,
    fontWeight: "600",
    flex: 1,
  },
  distanceWarningBanner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(245, 158, 11, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(245, 158, 11, 0.45)",
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
    gap: 10,
  },
  warningTitle: {
    color: "#FBBF24",
    fontSize: 12,
    fontWeight: "800",
  },
  warningSub: {
    color: "#FDE68A",
    fontSize: 11,
    marginTop: 2,
  },
  routeCard: {
    backgroundColor: "#0F172A",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#1E293B",
    padding: 12,
    marginBottom: 12,
  },
  routeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  dotGreen: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#10B981",
  },
  dotRed: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#E11D48",
  },
  routeLine: {
    width: 2,
    height: 10,
    backgroundColor: "#334155",
    marginLeft: 4,
    marginVertical: 2,
  },
  routeText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
    flex: 1,
  },
  inputSection: {
    marginBottom: 12,
  },
  sectionTitle: {
    color: "#94A3B8",
    fontSize: 11,
    fontWeight: "800",
    textTransform: "uppercase",
    marginBottom: 10,
    letterSpacing: 0.5,
  },
  rowInputs: {
    flexDirection: "row",
    gap: 10,
  },
  inputGroup: {
    marginBottom: 10,
  },
  inputLabel: {
    color: "#64748B",
    fontSize: 11,
    fontWeight: "600",
    marginBottom: 4,
  },
  wideInput: {
    backgroundColor: "#0F172A",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "600",
    width: "100%",
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 4,
  },
  vehicleTile: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#0F172A",
    borderWidth: 1,
    borderColor: "#1E293B",
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 16,
  },
  vehicleThumb: {
    width: 34,
    height: 34,
    borderRadius: 8,
  },
  vehicleName: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },
  vehiclePrice: {
    color: "#10B981",
    fontSize: 13,
    fontWeight: "800",
  },
  confirmButton: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#E11D48",
    paddingHorizontal: 20,
    paddingVertical: 15,
    borderRadius: 16,
    gap: 8,
  },
  confirmText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "800",
  },
});
