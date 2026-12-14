import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Animated,
  Easing,
  Image,
  Alert,
} from "react-native";
import Mapbox from "@rnmapbox/maps";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation, useRoute } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RouteProp } from "@react-navigation/native";
import type { CustomerStackParamList } from "./Navigation/CustomerTabs";
import api from "../api/client";

type MatchedRider = {
  name: string;
  phone: string;
  rating: string;
  trips: number;
  vehicle: string;
  plate: string;
  eta: string;
};

const MAPBOX_TOKEN = process.env.EXPO_PUBLIC_MAPBOX_TOKEN;

const calculateFareFromDistance = (
  distanceKm: number,
  vehicleType: string = "motorcycle"
): number => {
  const tier = vehicleType.toLowerCase();
  let baseFare = 1000;
  let perKmRate = 180;
  let minFare = 1200;

  if (tier.includes("bicycle") || tier.includes("pedal")) {
    baseFare = 600;
    perKmRate = 120;
    minFare = 800;
  } else if (tier.includes("car") || tier.includes("sedan")) {
    baseFare = 2200;
    perKmRate = 320;
    minFare = 2500;
  } else if (tier.includes("van") || tier.includes("truck")) {
    baseFare = 4500;
    perKmRate = 550;
    minFare = 5000;
  }

  const rawTotal = baseFare + distanceKm * perKmRate;
  const rounded = Math.round(rawTotal / 50) * 50;
  return Math.max(minFare, rounded);
};

const BROAD_PICKUP_LABELS = new Set([
  "",
  "lagos",
  "lagos, nigeria",
  "nigeria",
  "current location",
  "pickup location",
  "unknown",
]);

function isBroadPickupLabel(val: unknown): boolean {
  const clean = String(val ?? "").trim().toLowerCase();
  return BROAD_PICKUP_LABELS.has(clean);
}

export default function FindingRiderScreen() {
  const insets = useSafeAreaInsets();
  const navigation =
    useNavigation<NativeStackNavigationProp<CustomerStackParamList>>();
  const route = useRoute<RouteProp<CustomerStackParamList, "FindingRider">>();

  const params = (route.params || {}) as Record<string, any>;
  const orderId = params.orderId || "1";
  const dropoffName = params.dropoff || "Destination";
  const vehicleType = params.vehicleType || params.vehicleId || "MOTORCYCLE";

  const pickupCoords: [number, number] =
    Array.isArray(params.pickupCoords) && params.pickupCoords.length === 2
      ? params.pickupCoords
      : [3.3792, 6.5244];
  const dropoffCoords: [number, number] | null =
    Array.isArray(params.dropoffCoords) && params.dropoffCoords.length === 2
      ? params.dropoffCoords
      : null;

  const initialPickupName = String(params.pickup || "Current Location").trim();
  const [pickupName, setPickupName] = useState<string>(initialPickupName);
  const syncedPickupRef = useRef<string>(initialPickupName);

  useEffect(() => {
    setPickupName(initialPickupName);
  }, [initialPickupName]);

  useEffect(() => {
    let active = true;

    const syncResolvedPickup = async (resolvedAddress: string) => {
      const clean = resolvedAddress.trim();
      if (!clean || isBroadPickupLabel(clean)) return;
      if (active) setPickupName(clean);
      if (syncedPickupRef.current === clean || !orderId) return;
      syncedPickupRef.current = clean;

      try {
        await api.patch(`/orders/${orderId}/`, {
          pickup_address: clean,
          pickup_latitude: pickupCoords[1],
          pickup_longitude: pickupCoords[0],
        });
      } catch {
        // Fallback if order PATCH isn't allowed on this endpoint
      }
    };

    if (!isBroadPickupLabel(initialPickupName)) {
      syncResolvedPickup(initialPickupName);
      return () => {
        active = false;
      };
    }

    if (!MAPBOX_TOKEN) return;

    const [lng, lat] = pickupCoords;
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json?types=address,poi,neighborhood,locality&limit=1&access_token=${encodeURIComponent(
      MAPBOX_TOKEN
    )}`;

    fetch(url)
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        const feature = data?.features?.[0];
        const streetAddress = String(
          feature?.place_name || feature?.text || ""
        ).trim();
        if (streetAddress && !isBroadPickupLabel(streetAddress)) {
          syncResolvedPickup(streetAddress);
        }
      })
      .catch((err) => {
        console.log("Pickup reverse-geocode error:", err);
      });

    return () => {
      active = false;
    };
  }, [initialPickupName, orderId, pickupCoords[0], pickupCoords[1]]);

  const passedNumeric = Number(params.numericPrice) || 0;
  const parsedRouteFare =
    passedNumeric > 0
      ? passedNumeric
      : Number(String(params.price || "").replace(/[^0-9.]/g, "")) || 0;

  const initialDistanceKm = Number(params.distanceKm) || 0;
  const initialCalculatedFare =
    parsedRouteFare > 0
      ? parsedRouteFare
      : initialDistanceKm > 0
      ? calculateFareFromDistance(initialDistanceKm, vehicleType)
      : 0;

  const [baseFare, setBaseFare] = useState<number>(initialCalculatedFare);
  const [fareAmount, setFareAmount] = useState<number>(initialCalculatedFare);
  const [routeDistanceKm, setRouteDistanceKm] =
    useState<number>(initialDistanceKm);
  const [fareSynced, setFareSynced] = useState<boolean>(
    initialCalculatedFare > 0
  );
  const [secondsElapsed, setSecondsElapsed] = useState(0);
  const [driverViewsCount, setDriverViewsCount] = useState(4);
  const [matchedRider, setMatchedRider] = useState<MatchedRider | null>(null);
  const [isUpdatingFare, setIsUpdatingFare] = useState(false);

  const userModifiedFareRef = useRef<boolean>(false);

  const pulse1 = useRef(new Animated.Value(0)).current;
  const pulse2 = useRef(new Animated.Value(0)).current;
  const pulse3 = useRef(new Animated.Value(0)).current;
  const rotateAnim = useRef(new Animated.Value(0)).current;
  const bounceAnim = useRef(new Animated.Value(1)).current;
  const sweepBarAnim = useRef(new Animated.Value(0)).current;
  const [isCancelling, setIsCancelling] = useState(false);

  useEffect(() => {
    const startInfiniteRing = (animVal: Animated.Value) => {
      animVal.setValue(0);
      return Animated.loop(
        Animated.timing(animVal, {
          toValue: 1,
          duration: 3000,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        })
      );
    };

    const loop1 = startInfiniteRing(pulse1);
    const loop2 = startInfiniteRing(pulse2);
    const loop3 = startInfiniteRing(pulse3);

    loop1.start();
    const t2 = setTimeout(() => loop2.start(), 1000);
    const t3 = setTimeout(() => loop3.start(), 2000);

    const spinLoop = Animated.loop(
      Animated.timing(rotateAnim, {
        toValue: 1,
        duration: 3200,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );

    const bounceLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(bounceAnim, {
          toValue: 1.14,
          duration: 750,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(bounceAnim, {
          toValue: 1,
          duration: 750,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );

    const barLoop = Animated.loop(
      Animated.timing(sweepBarAnim, {
        toValue: 1,
        duration: 1800,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      })
    );

    spinLoop.start();
    bounceLoop.start();
    barLoop.start();

    return () => {
      clearTimeout(t2);
      clearTimeout(t3);
      loop1.stop();
      loop2.stop();
      loop3.stop();
      spinLoop.stop();
      bounceLoop.stop();
      barLoop.stop();
    };
  }, []);

  useEffect(() => {
    if (initialCalculatedFare > 0) {
      api
        .patch(`/orders/${orderId}/update-fare/`, {
          base_earnings: initialCalculatedFare,
          dynamic_earnings: initialCalculatedFare,
          fare: initialCalculatedFare,
        })
        .catch((err) => console.log("Initial fare sync note:", err));
    }
  }, [orderId, initialCalculatedFare]);

  useEffect(() => {
    if (fareSynced || !dropoffCoords || !MAPBOX_TOKEN) return;

    const computeExactRoutePrice = async () => {
      try {
        const coords = `${pickupCoords[0]},${pickupCoords[1]};${dropoffCoords[0]},${dropoffCoords[1]}`;
        const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${coords}?overview=false&access_token=${encodeURIComponent(
          MAPBOX_TOKEN
        )}`;
        const res = await fetch(url);
        const data = await res.json();
        if (data.code === "Ok" && data.routes?.length) {
          const km = data.routes[0].distance / 1000;
          const computedFare = calculateFareFromDistance(km, vehicleType);
          setRouteDistanceKm(km);
          if (!userModifiedFareRef.current && fareAmount === 0) {
            setBaseFare(computedFare);
            setFareAmount(computedFare);
            setFareSynced(true);
          }
        }
      } catch (err) {
        console.log("Mapbox fallback fare calculation error:", err);
      }
    };

    computeExactRoutePrice();
  }, [fareSynced, dropoffCoords, pickupCoords, vehicleType, fareAmount]);

  useEffect(() => {
    if (matchedRider) return;

    const timer = setInterval(() => {
      setSecondsElapsed((prev) => prev + 1);
    }, 1000);

    const driverInterval = setInterval(() => {
      setDriverViewsCount((prev) =>
        Math.min(prev + Math.floor(Math.random() * 2) + 1, 45)
      );
    }, 3500);

    const fetchOrderStatus = async () => {
      try {
        const response = await api.get(`/orders/${orderId}/status/`);
        const data = response.data;
        const orderObj = data.order || data;

        const backendPickup = String(
          orderObj.pickup_address || orderObj.pickup || ""
        ).trim();
        if (
          backendPickup &&
          !isBroadPickupLabel(backendPickup) &&
          isBroadPickupLabel(pickupName)
        ) {
          setPickupName(backendPickup);
        }

        const backendDistance = Number(
          orderObj.distance_km ?? orderObj.distance ?? 0
        );
        if (backendDistance > 0 && routeDistanceKm === 0) {
          setRouteDistanceKm(backendDistance);
        }

        let backendFare = Number(
          orderObj.dynamic_earnings ??
            orderObj.base_earnings ??
            orderObj.total_fare ??
            orderObj.fare ??
            orderObj.price ??
            0
        );

        if (backendFare <= 0 && backendDistance > 0) {
          backendFare = calculateFareFromDistance(
            backendDistance,
            orderObj.required_vehicle || vehicleType
          );
        }

        if (backendFare > 0 && !userModifiedFareRef.current && !isUpdatingFare) {
          if (initialCalculatedFare === 0 && fareAmount === 0) {
            if (baseFare === 0) setBaseFare(backendFare);
            setFareAmount(backendFare);
            setFareSynced(true);
          }
        }

        const currentStatus = String(
          orderObj.status || data.status || ""
        ).toUpperCase();
        const riderObj = orderObj.rider || data.rider;

        if (
          [
            "ACCEPTED",
            "ARRIVED_PICKUP",
            "PICKED_UP",
            "IN_TRANSIT",
          ].includes(currentStatus) &&
          riderObj
        ) {
          setMatchedRider({
            name:
              riderObj.full_name ||
              `${riderObj.first_name || ""} ${riderObj.last_name || ""}`.trim() ||
              "Assigned Rider",
            phone: riderObj.phone_number || "",
            rating: String(riderObj.rating || "4.9"),
            trips: Number(riderObj.total_trips || 0),
            vehicle:
              riderObj.vehicle_model ||
              riderObj.vehicle_type ||
              "Dispatch Vehicle",
            plate: riderObj.plate_number || "LAGOS-CDX",
            eta: riderObj.eta || "2 mins away",
          });
        }
      } catch (err) {
        console.log("Polling order status error:", err);
      }
    };

    fetchOrderStatus();
    const pollInterval = setInterval(fetchOrderStatus, 4000);

    return () => {
      clearInterval(timer);
      clearInterval(driverInterval);
      clearInterval(pollInterval);
    };
  }, [
    matchedRider,
    orderId,
    isUpdatingFare,
    baseFare,
    routeDistanceKm,
    vehicleType,
    fareAmount,
    initialCalculatedFare,
    pickupName,
  ]);

  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${s < 10 ? "0" : ""}${s}`;
  };

  const syncFareToBackend = async (newFare: number, showToast = false) => {
    userModifiedFareRef.current = true;
    setFareAmount(newFare);
    setFareSynced(true);
    setIsUpdatingFare(true);
    try {
      await api.patch(`/orders/${orderId}/update-fare/`, {
        base_earnings: newFare,
        dynamic_earnings: newFare,
        fare: newFare,
      });
      if (showToast) {
        Alert.alert(
          "Priority Boosted",
          `Your offer is now ₦${newFare.toLocaleString(
            "en-NG"
          )}. Nearby riders have been alerted.`
        );
      }
    } catch (err) {
      console.log("Fare sync note:", err);
    } finally {
      setIsUpdatingFare(false);
    }
  };

  const handleDecreaseFare = () => {
    if (matchedRider || isUpdatingFare) return;
    const referenceBase = baseFare || initialCalculatedFare || 600;
    const minAllowed = Math.max(600, Math.floor(referenceBase * 0.85));
    const nextFare = Math.max(minAllowed, fareAmount - 200);
    if (nextFare === fareAmount) {
      Alert.alert(
        "Minimum Route Fare",
        `₦${minAllowed.toLocaleString(
          "en-NG"
        )} is the minimum recommended fare for this route distance.`
      );
      return;
    }
    syncFareToBackend(nextFare);
  };

  const handleIncreaseFare = () => {
    if (matchedRider || isUpdatingFare) return;
    syncFareToBackend(fareAmount + 200);
  };

  const handleBoostFare = () => {
    if (matchedRider || isUpdatingFare) return;
    syncFareToBackend(fareAmount + 500, true);
  };

  const handleCancelRequest = async () => {
    if (isCancelling) return;
    setIsCancelling(true);
    try {
      await api.patch(`/orders/${orderId}/status/`, {
        status: "CANCELLED",
        reason: "Cancelled by customer",
      });
      navigation.goBack();
    } catch (err: any) {
      const data = err?.response?.data;
      console.log("Cancel status 400 payload:", data);
      const msg =
        data?.error ||
        data?.detail ||
        data?.message ||
        (typeof data === "string" ? data : JSON.stringify(data)) ||
        "Could not cancel order.";
      Alert.alert("Cancel Failed", String(msg));
    } finally {
      setIsCancelling(false);
    }
  };


  const spin = rotateAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "360deg"],
  });

  const barTranslateX = sweepBarAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-180, 360],
  });

  const renderPulseRing = (animVal: Animated.Value, key: string) => {
    const scale = animVal.interpolate({
      inputRange: [0, 1],
      outputRange: [0.35, 4.4],
    });
    const opacity = animVal.interpolate({
      inputRange: [0, 0.25, 1],
      outputRange: [0.85, 0.45, 0],
    });

    return (
      <Animated.View
        key={key}
        style={{
          position: "absolute",
          width: 92,
          height: 92,
          borderRadius: 46,
          borderWidth: 2,
          borderColor: matchedRider ? "#10B981" : "#38BDF8",
          backgroundColor: matchedRider
            ? "rgba(16, 185, 129, 0.16)"
            : "rgba(56, 189, 248, 0.14)",
          transform: [{ scale }],
          opacity,
        }}
      />
    );
  };

  return (
    <View className="flex-1 bg-[#06090F]">
      <View className="absolute inset-0 bg-[#0B101D]">
        <Mapbox.MapView
          style={{ flex: 1 }}
          styleURL={Mapbox.StyleURL.Dark}
          scaleBarEnabled={false}
          logoEnabled={false}
          attributionEnabled={false}
        >
          <Mapbox.Camera
            defaultSettings={{
              centerCoordinate: pickupCoords,
              zoomLevel: 15.2,
              pitch: 45,
            }}
          />

          <Mapbox.MarkerView id="search-pulse-center" coordinate={pickupCoords}>
            <View className="items-center justify-center w-48 h-48">
              {renderPulseRing(pulse1, "ring1")}
              {renderPulseRing(pulse2, "ring2")}
              {renderPulseRing(pulse3, "ring3")}

              <Animated.View
                style={{
                  position: "absolute",
                  width: 146,
                  height: 146,
                  borderRadius: 73,
                  borderTopWidth: 3,
                  borderRightWidth: 1.5,
                  borderColor: matchedRider ? "#10B981" : "#38BDF8",
                  transform: [{ rotate: spin }],
                  opacity: 0.85,
                }}
              />

              <Animated.View
                style={{ transform: [{ scale: bounceAnim }] }}
                className={`w-16 h-16 rounded-full bg-[#090D16] border-2 ${
                  matchedRider ? "border-emerald-400" : "border-[#38BDF8]"
                } items-center justify-center shadow-2xl z-20 overflow-hidden`}
              >
                <Image
                  source={{
                    uri: "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=200",
                  }}
                  className="w-full h-full"
                  resizeMode="cover"
                />
              </Animated.View>
            </View>
          </Mapbox.MarkerView>
        </Mapbox.MapView>
      </View>

      <View
        className="absolute left-5 right-5 z-10 flex-row items-center justify-between bg-slate-950/90 border border-slate-800 px-4 py-3 rounded-2xl shadow-xl"
        style={{ top: insets.top + 10 }}
      >
        <Text className="text-white text-xs font-bold">
          {matchedRider
            ? "✓ Rider Accepted Your Order!"
            : `${driverViewsCount} verified riders active nearby`}
        </Text>

        <View className="flex-row items-center">
          <View
            className={`w-7 h-7 rounded-full ${
              matchedRider ? "bg-emerald-500" : "bg-sky-500"
            } border border-slate-900 items-center justify-center`}
          >
            <Ionicons
              name={matchedRider ? "checkmark" : "radio"}
              size={14}
              color="#FFF"
            />
          </View>
        </View>
      </View>

      <View
        className="absolute bottom-0 left-0 right-0 bg-[#090D16] rounded-t-[32px] border-t border-slate-800 px-5 pt-3 shadow-2xl z-10"
        style={{ paddingBottom: Math.max(insets.bottom + 10, 20) }}
      >
        <View className="w-12 h-1.5 rounded-full bg-slate-700 self-center mb-4" />

        {matchedRider ? (
          <View>
            <View className="items-center mb-4">
              <View className="bg-emerald-500/10 border border-emerald-500/30 px-3 py-1 rounded-full mb-2">
                <Text className="text-emerald-400 text-xs font-extrabold uppercase tracking-wider">
                  Rider Found • {matchedRider.eta}
                </Text>
              </View>
              <Text className="text-white text-2xl font-black">
                {matchedRider.name}
              </Text>
              <Text className="text-slate-400 text-xs mt-0.5">
                ★ {matchedRider.rating} ({matchedRider.trips} trips) •{" "}
                {matchedRider.vehicle} ({matchedRider.plate})
              </Text>
            </View>

            <View className="bg-[#111B2A] border border-slate-800 rounded-2xl p-4 mb-4 flex-row items-center justify-between">
              <View>
                <Text className="text-slate-400 text-[10px] font-bold uppercase">
                  Agreed Fare
                </Text>
                <Text className="text-white text-xl font-black mt-0.5">
                  ₦{fareAmount.toLocaleString("en-NG")}
                </Text>
              </View>
              <View className="bg-emerald-500/20 px-3 py-1.5 rounded-xl border border-emerald-500/30">
                <Text className="text-emerald-400 text-xs font-bold">
                  Secured
                </Text>
              </View>
            </View>

            <TouchableOpacity
              onPress={() => {
                navigation.navigate("DeliveryTracking", {
                  orderId,
                  dropoffPin: params.dropoffPin,
                  pickupCoords,
                  dropoffCoords,
                  price: `₦${fareAmount.toLocaleString("en-NG")}`,
                  serviceType: "delivery",
                });
              }}
              className="bg-emerald-500 rounded-2xl py-4 items-center justify-center shadow-lg mb-2"
              activeOpacity={0.85}
            >
              <Text className="text-slate-950 font-black text-base">
                Track Delivery & Meet Rider
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View>
            <View className="flex-row items-center justify-between mb-2">
              <View>
                <Text className="text-white text-xl font-extrabold">
                  Broadcasting to riders...
                </Text>
                <Text className="text-sky-400 text-xs font-semibold mt-0.5">
                  Live dispatch queue (Order #{orderId})
                  {routeDistanceKm > 0
                    ? ` • ${routeDistanceKm.toFixed(1)} km`
                    : ""}
                </Text>
              </View>
              <Text className="text-white text-lg font-black">
                {formatTimer(secondsElapsed)}
              </Text>
            </View>

            <View className="w-full h-1.5 bg-slate-800 rounded-full my-3 overflow-hidden">
              <Animated.View
                style={{
                  width: 140,
                  height: "100%",
                  backgroundColor: "#38BDF8",
                  borderRadius: 999,
                  transform: [{ translateX: barTranslateX }],
                }}
              />
            </View>

            <View className="bg-[#111B2A] border border-slate-800 rounded-2xl p-3 mb-3 flex-row items-center justify-between">
              <TouchableOpacity
                onPress={handleDecreaseFare}
                disabled={isUpdatingFare || !fareSynced}
                className="w-12 h-12 rounded-xl bg-slate-800 border border-slate-700 items-center justify-center active:bg-slate-700"
              >
                <Ionicons name="remove" size={22} color="#FFFFFF" />
              </TouchableOpacity>

              <View className="items-center">
                <Text className="text-slate-400 text-[10px] font-bold tracking-widest uppercase">
                  {isUpdatingFare ? "Syncing Offer..." : "Offered Fare"}
                </Text>
                <Text className="text-white text-2xl font-black mt-0.5">
                  {fareSynced
                    ? `₦${fareAmount.toLocaleString("en-NG")}`
                    : "Calculating fare..."}
                </Text>
              </View>

              <TouchableOpacity
                onPress={handleIncreaseFare}
                disabled={isUpdatingFare || !fareSynced}
                className="w-12 h-12 rounded-xl bg-slate-800 border border-slate-700 items-center justify-center active:bg-slate-700"
              >
                <Ionicons name="add" size={22} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            {secondsElapsed > 15 && fareSynced && (
              <TouchableOpacity
                onPress={handleBoostFare}
                disabled={isUpdatingFare}
                className="bg-amber-500/20 border border-amber-500/40 rounded-xl py-2.5 px-4 mb-3 flex-row items-center justify-center gap-2"
                activeOpacity={0.8}
              >
                <Ionicons name="flash" size={16} color="#F59E0B" />
                <Text className="text-amber-400 text-xs font-bold">
                  Boost Priority (+₦500 to grab rider faster)
                </Text>
              </TouchableOpacity>
            )}

            <View className="bg-[#111B2A] border border-slate-800 rounded-2xl p-3 mb-3">
              <View className="flex-row items-center mb-2">
                <View className="w-2.5 h-2.5 rounded-full bg-emerald-500 mr-3" />
                <Text
                  className="text-white text-xs font-bold flex-1"
                  numberOfLines={1}
                >
                  {pickupName}
                </Text>
              </View>
              <View className="flex-row items-center">
                <View className="w-2.5 h-2.5 rounded-full bg-[#E11D48] mr-3" />
                <Text
                  className="text-white text-xs font-bold flex-1"
                  numberOfLines={1}
                >
                  {dropoffName}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              onPress={handleCancelRequest}
              disabled={isCancelling}
              className="bg-[#E11D48] rounded-2xl py-3.5 items-center justify-center shadow-lg"
              activeOpacity={0.85}
            >
              <Text className="text-white font-black text-sm">
                {isCancelling ? "Cancelling..." : "Cancel request"}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </View>
  );
}
