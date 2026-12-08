import React, { useState, useEffect, useRef, useCallback } from 'react';
import { StyleSheet, View, Text, TouchableOpacity, Image, Animated, Alert, ImageSourcePropType } from 'react-native';
import Mapbox from '@rnmapbox/maps';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { CustomerStackParamList } from "./Navigation/CustomerTabs";

import RouteSearchScreen, { type Place } from "./RouteSearchScreen";
import RideOptionsScreen, { type RideOption } from "./RideOptionsScreen";
import BottomSheet from './components/BottomSheet';
import DeliveryReviewScreen from "./DeliveryReviewScreen";
import apiClient, { bookDeliveryOrder } from "../api/client";

const MAPBOX_TOKEN = process.env.EXPO_PUBLIC_MAPBOX_TOKEN;
const API_BASE_URL = (process.env.EXPO_PUBLIC_API_URL || "").replace(/\/api\/?$/, "");
const RECENT_DROPOFF_KEY = "@codaexpress_recent_dropoff";
const DEFAULT_AVATAR = require('../../assets/MinimalPinkDefaultAvatarIcon.png');

if (!MAPBOX_TOKEN) {
  console.warn("Mapbox public token is missing from .env");
} else {
  Mapbox.setAccessToken(MAPBOX_TOKEN);
}

type LiveRider = {
  id: string;
  name?: string;
  vehicle_type: 'BICYCLE' | 'MOTORCYCLE' | 'CAR';
  longitude: number;
  latitude: number;
  heading?: number;
};

const extractAvatarUrl = (data: any): string | null => {
  if (!data || typeof data !== "object") return null;
  const raw =
    data.profile_picture ||
    data.avatar ||
    data.photo ||
    data.image ||
    data.profile?.profile_picture ||
    data.profile?.avatar ||
    data.profile?.photo ||
    data.profile?.image ||
    null;

  if (!raw || typeof raw !== "string") return null;
  if (raw.startsWith("http://") || raw.startsWith("https://") || raw.startsWith("file://")) {
    return raw;
  }
  return API_BASE_URL ? `${API_BASE_URL}${raw.startsWith("/") ? "" : "/"}${raw}` : raw;
};

const getRiderVehicleImage = (vehicleType?: string): ImageSourcePropType => {
  const normalized = (vehicleType || '').toUpperCase();
  if (normalized === 'BICYCLE') return require('../../assets/bisycle_move.png');
  if (normalized === 'CAR') return require('../../assets/car.png');
  return require('../../assets/bike-man-on-rider.png');
};

const parseNairaPrice = (price: string | number | undefined): number => {
  if (typeof price === "number" && Number.isFinite(price)) return price;
  const cleaned = String(price || "").replace(/[^0-9.]/g, "");
  return Number(cleaned) || 0;
};

const PackageDelivery = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<CustomerStackParamList>>();

  const [currentPickup, setCurrentPickup] = useState<Place | null>(null);
  const [recentDropoffName, setRecentDropoffName] = useState<string | null>(null);

  const [showRouteSearch, setShowRouteSearch] = useState(false);
  const [showRideOptions, setShowRideOptions] = useState(false);
  const [selectedRoute, setSelectedRoute] = useState<{ pickup: Place; dropoff: Place } | null>(null);

  const [userCoords, setUserCoords] = useState<[number, number] | null>(null);
  const [userAvatarUrl, setUserAvatarUrl] = useState<string | null>(null);
  const [liveRiders, setLiveRiders] = useState<LiveRider[]>([]);
  const [statusText, setStatusText] = useState("Looking for GPS...");
  const [isDark, setIsDark] = useState(true);

  const bounceAnim = useRef(new Animated.Value(0)).current;
  const nearbyDisabledRef = useRef(false);
  const [showReview, setShowReview] = useState(false);
  const [selectedVehicle, setSelectedVehicle] = useState<RideOption | null>(null);

  // 1. Load real customer profile photo from /api/auth/users/me/ + local storage
  const loadCustomerAvatar = useCallback(async () => {
    try {
      const storedProfile = await AsyncStorage.getItem("@codaexpress_user_profile");
      if (storedProfile) {
        const parsed = JSON.parse(storedProfile);
        const cachedPhoto = extractAvatarUrl(parsed);
        if (cachedPhoto) setUserAvatarUrl(cachedPhoto);
      }

      const res = await apiClient.get("auth/users/me/");
      const remoteData = res?.data;
      if (remoteData) {
        const remotePhoto = extractAvatarUrl(remoteData);
        if (remotePhoto) setUserAvatarUrl(remotePhoto);
        await AsyncStorage.setItem("@codaexpress_user_profile", JSON.stringify(remoteData));
      }
    } catch (err) {
      console.log("Profile avatar load error:", err);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadCustomerAvatar();
    }, [loadCustomerAvatar])
  );

  // 2. Poll real online riders from Django every 5 seconds (stops if endpoint returns 404)
  useEffect(() => {
    if (!userCoords || nearbyDisabledRef.current) return;
    let active = true;
    let interval: ReturnType<typeof setInterval> | null = null;

    const fetchNearbyLiveRiders = async () => {
      try {
        const [lng, lat] = userCoords;
        const response = await apiClient.get("riders/nearby/", {
          params: { lat, lng, radius_km: 15 },
        });
        if (!active) return;

        const rawList = Array.isArray(response.data)
          ? response.data
          : response.data?.riders || response.data?.results || [];

        const normalized: LiveRider[] = rawList
          .map((item: any) => {
            const rLng = Number(item.longitude ?? item.lng ?? item.current_longitude);
            const rLat = Number(item.latitude ?? item.lat ?? item.current_latitude);
            if (!Number.isFinite(rLng) || !Number.isFinite(rLat)) return null;
            return {
              id: String(item.id ?? item.rider_id),
              name: item.name || item.full_name || "Rider",
              vehicle_type: (item.vehicle_type || "MOTORCYCLE").toUpperCase() as LiveRider["vehicle_type"],
              longitude: rLng,
              latitude: rLat,
              heading: Number(item.heading ?? 0),
            };
          })
          .filter(Boolean) as LiveRider[];

        setLiveRiders(normalized);
      } catch (err: any) {
        if (err?.response?.status === 404) {
          nearbyDisabledRef.current = true;
          if (interval) clearInterval(interval);
        }
      }
    };

    fetchNearbyLiveRiders();
    interval = setInterval(fetchNearbyLiveRiders, 5000);

    return () => {
      active = false;
      if (interval) clearInterval(interval);
    };
  }, [userCoords]);

  useEffect(() => {
    AsyncStorage.getItem(RECENT_DROPOFF_KEY)
      .then((saved) => {
        if (saved) setRecentDropoffName(saved);
      })
      .catch((err) => console.log("Recent dropoff read error:", err));
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function initInstantGPS() {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') {
          if (isMounted) setStatusText("GPS Permission denied");
          return;
        }

        const lastKnown = await Location.getLastKnownPositionAsync({});
        if (lastKnown && isMounted) {
          const { longitude, latitude } = lastKnown.coords;
          setUserCoords([longitude, latitude]);
          setStatusText("CodaExpress Active");

          Animated.spring(bounceAnim, {
            toValue: 1,
            friction: 4,
            tension: 50,
            useNativeDriver: true,
          }).start();

          setCurrentPickup({
            id: "gps-pickup",
            name: "Current Location",
            address: "Fetching address...",
            coordinates: [longitude, latitude],
          });
        }

        const freshLocation = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });

        const { longitude, latitude } = freshLocation.coords;
        if (isMounted) {
          setUserCoords([longitude, latitude]);
          setStatusText("CodaExpress Active");

          Animated.spring(bounceAnim, {
            toValue: 1,
            friction: 4,
            tension: 50,
            useNativeDriver: true,
          }).start();
        }

        Location.reverseGeocodeAsync({ latitude, longitude })
          .then((addresses) => {
            if (!isMounted || !addresses.length) return;
            const address = addresses[0];
            const street = [address.streetNumber, address.street].filter(Boolean).join(" ");
            const name = street || address.name || address.district || "Current location";

            setCurrentPickup({
              id: "gps-pickup",
              name,
              address: [address.city, address.region, address.country].filter(Boolean).join(", "),
              coordinates: [longitude, latitude],
            });
          })
          .catch((err) => console.log("Background reverse geocode error:", err));

      } catch (error) {
        console.log("GPS Init Error:", error);
        if (isMounted) setStatusText("Enable GPS to locate");
      }
    }

    initInstantGPS();

    return () => {
      isMounted = false;
    };
  }, []);

  const mapVehicleTier = (
    vehicle: RideOption,
    override?: 'BICYCLE' | 'MOTORCYCLE' | 'CAR'
  ): 'BICYCLE' | 'MOTORCYCLE' | 'CAR' => {
    if (override === 'BICYCLE' || override === 'MOTORCYCLE' || override === 'CAR') {
      return override;
    }
    if (
      vehicle.vehicleType === 'BICYCLE' ||
      vehicle.vehicleType === 'MOTORCYCLE' ||
      vehicle.vehicleType === 'CAR'
    ) {
      return vehicle.vehicleType;
    }
    if (
      vehicle.required_vehicle === 'BICYCLE' ||
      vehicle.required_vehicle === 'MOTORCYCLE' ||
      vehicle.required_vehicle === 'CAR'
    ) {
      return vehicle.required_vehicle;
    }
    const raw = `${vehicle.id || ''} ${vehicle.name || ''}`.toUpperCase();
    if (raw.includes('BICYCLE') || raw.includes('CYCLE') || vehicle.id === '2') {
      return 'BICYCLE';
    }
    if (raw.includes('CAR') || raw.includes('VAN') || vehicle.id === '3') {
      return 'CAR';
    }
    return 'MOTORCYCLE';
  };

  // 1. FULL-SCREEN ROUTE SEARCH MODAL
  if (showRouteSearch) {
    return (
      <GestureHandlerRootView style={{ flex: 1 }}>
        <RouteSearchScreen
          onBack={() => setShowRouteSearch(false)}
          initialPickup={selectedRoute?.pickup ?? currentPickup}
          onContinue={async (route) => {
            setSelectedRoute(route);
            setRecentDropoffName(route.dropoff.name);
            AsyncStorage.setItem(RECENT_DROPOFF_KEY, route.dropoff.name).catch(() => {});
            setShowRouteSearch(false);
            setShowRideOptions(true);
          }}
        />
      </GestureHandlerRootView>
    );
  }

  // 2. RIDE OPTIONS SCREEN
  if (showRideOptions && selectedRoute) {
    return (
      <GestureHandlerRootView style={{ flex: 1 }}>
        <RideOptionsScreen
          route={selectedRoute}
          onBack={() => {
            setShowRideOptions(false);
            setShowRouteSearch(true);
          }}
          onConfirm={(vehicle) => {
            setSelectedVehicle(vehicle);
            setShowRideOptions(false);
            setShowReview(true);
          }}
        />
      </GestureHandlerRootView>
    );
  }

  // 3. DELIVERY REVIEW SCREEN
  if (showReview && selectedRoute && selectedVehicle) {
    return (
      <GestureHandlerRootView style={{ flex: 1 }}>
        <DeliveryReviewScreen
          route={selectedRoute}
          vehicle={selectedVehicle}
          onBack={() => {
            setShowReview(false);
            setShowRideOptions(true);
          }}
          onEditLocations={() => {
            setShowReview(false);
            setShowRouteSearch(true);
          }}
          onConfirm={async (details) => {
            try {
              const exactFare =
                details?.numericPrice && details.numericPrice > 0
                  ? details.numericPrice
                  : parseNairaPrice(details?.finalPrice || selectedVehicle.price);

              const exactDistanceStr =
                details?.distanceKm !== null && details?.distanceKm !== undefined
                  ? `${details.distanceKm.toFixed(1)} km`
                  : selectedVehicle.distance || "3.5 km";

              const resolvedTier = mapVehicleTier(
                selectedVehicle,
                details?.required_vehicle
              );

              const createdOrder = await bookDeliveryOrder({
                pickup_address: selectedRoute.pickup.address || selectedRoute.pickup.name,
                pickup_contact_name: details?.pickupContactName || "Sender",
                pickup_contact_phone: details?.pickupContactPhone || "",
                dropoff_address: selectedRoute.dropoff.address || selectedRoute.dropoff.name,
                dropoff_contact_name: details?.dropoffContactName || "Recipient",
                dropoff_contact_phone: details?.dropoffContactPhone || "",
                package_type: details?.packageType || "Standard Parcel",
                descriptions: details?.descriptions || "",
                required_vehicle: resolvedTier,
                distance: exactDistanceStr,
                estimated_earnings: exactFare,
              });

              setShowReview(false);
              navigation.navigate("FindingRider", {
                orderId: String(createdOrder.id),
                dropoffPin: createdOrder.dropoff_pin,
                pickup: selectedRoute.pickup.name,
                dropoff: selectedRoute.dropoff.name,
                pickupCoords: selectedRoute.pickup.coordinates,
                dropoffCoords: selectedRoute.dropoff.coordinates,
                distanceKm: details?.distanceKm ?? undefined,
                vehicleId: selectedVehicle.id,
                vehicleType: resolvedTier,
                price: `₦${exactFare.toLocaleString("en-NG")}`,
                numericPrice: exactFare,
                serviceType: "delivery",
              });
            } catch (error: any) {
              console.error("Booking failed:", error?.response?.data || error);
              Alert.alert(
                "Booking Failed",
                error?.response?.data?.detail || "Unable to place order. Please check your connection and try again."
              );
            }
          }}
        />
      </GestureHandlerRootView>
    );
  }

  // 4. MAIN MAP VIEW & BOTTOM SHEET
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <View style={styles.container}>
        <Mapbox.MapView 
          style={styles.map} 
          styleURL={isDark ? Mapbox.StyleURL.Dark : Mapbox.StyleURL.Light}
          scaleBarEnabled={false}
          logoEnabled={false}
          attributionEnabled={false}
          pitchEnabled={true}
          rotateEnabled={true}
          scrollEnabled={true}
          zoomEnabled={true}
        >
          {userCoords && (
            <Mapbox.Camera
              zoomLevel={15}
              centerCoordinate={userCoords}
              animationMode={'flyTo'}
            />
          )}

          {/* REAL CUSTOMER AVATAR PIN */}
          {userCoords && (
            <Mapbox.MarkerView
              key={`user-avatar-${userAvatarUrl || "default"}`}
              id="userAvatarMarker"
              coordinate={userCoords}
            >
              <Animated.View style={[styles.pinWrapper, { transform: [{ scale: bounceAnim }] }]}>
                <View style={styles.avatarContainer}>
                  <Image 
                    source={userAvatarUrl ? { uri: userAvatarUrl } : DEFAULT_AVATAR} 
                    style={styles.avatarImage} 
                    resizeMode="cover"
                    onError={() => setUserAvatarUrl(null)}
                  />
                </View>
                <View style={styles.pinStem} />
              </Animated.View>
            </Mapbox.MarkerView>
          )}

          {/* REAL LIVE ONLINE RIDERS MOVING ON THE MAP */}
          {liveRiders.map((rider) => (
            <Mapbox.MarkerView
              key={rider.id}
              id={`live-rider-${rider.id}`}
              coordinate={[rider.longitude, rider.latitude]}
            >
              <View style={styles.vehicleContainer}>
                <Image 
                  source={getRiderVehicleImage(rider.vehicle_type)} 
                  style={[
                    styles.vehicleImage,
                    rider.heading ? { transform: [{ rotate: `${rider.heading}deg` }] } : undefined,
                  ]} 
                  resizeMode="contain"
                />
              </View>
            </Mapbox.MarkerView>
          ))}

          {selectedRoute?.dropoff?.coordinates && (
            <Mapbox.MarkerView id="selectedDropoffMarker" coordinate={selectedRoute.dropoff.coordinates}>
              <View style={styles.vehicleContainer}>
                <Image 
                  source={require('../../assets/location.png')} 
                  style={styles.vehicleImage} 
                  resizeMode="cover"
                />
              </View>
            </Mapbox.MarkerView>
          )}
        </Mapbox.MapView>

        {/* TOP FLOATING BAR */}
        <View style={[styles.topBar, { top: insets.top + 10 }]} pointerEvents="box-none">
          <View style={styles.statusBox}>
            <Text style={{ color: '#fff', fontWeight: 'bold' }}>
              {statusText}{liveRiders.length > 0 ? ` • ${liveRiders.length} online` : ""}
            </Text>
          </View>
          <TouchableOpacity 
            style={styles.toggleButton} 
            onPress={() => setIsDark(!isDark)}
            activeOpacity={0.8}
          >
            <Ionicons name={isDark ? "sunny" : "moon"} size={20} color="#FFF" />
          </TouchableOpacity>
        </View>

        {/* DRAGGABLE BOTTOM SHEET */}
        <BottomSheet
          bottomOffset={insets.bottom + 12}
          maxDrag={-300}
          destination={selectedRoute?.dropoff.name ?? recentDropoffName}
          onVehicleSelect={(vehicle) => console.log("Selected vehicle:", vehicle)}
          onSearchPress={() => setShowRouteSearch(true)}
          onLocationPress={() => setShowRouteSearch(true)}
        />
      </View>
    </GestureHandlerRootView>
  );
};

export default PackageDelivery;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#090D16',
  },
  map: {
    flex: 1,
  },
  topBar: {
    position: 'absolute',
    left: 20,
    right: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    zIndex: 10,
  },
  statusBox: {
    backgroundColor: 'rgba(9, 13, 22, 0.9)',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#334155',
  },
  toggleButton: {
    backgroundColor: '#E11D48',
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.5,
    shadowRadius: 3,
  },
  pinWrapper: {
    alignItems: 'center',
  },
  avatarContainer: {
    width: 54,
    height: 54,
    borderRadius: 27, 
    backgroundColor: '#090D16', 
    borderWidth: 3,
    borderColor: '#E11D48',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.8,
    shadowRadius: 5,
    elevation: 8,
  },
  avatarImage: {
    width: 54,
    height: 54,
  },
  vehicleContainer: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#090D16',
    borderWidth: 2,
    borderColor: '#10B981',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.6,
    shadowRadius: 4,
    elevation: 6,
  },
  vehicleImage: {
    width: 36,
    height: 36,
  },
  pinStem: {
    width: 4,
    height: 14,
    backgroundColor: '#E11D48',
    borderRadius: 2,
    marginTop: -2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.5,
    shadowRadius: 2,
  },
});
