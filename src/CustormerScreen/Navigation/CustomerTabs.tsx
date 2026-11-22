import React, { useEffect } from "react";
import {
  createNativeStackNavigator,
} from "@react-navigation/native-stack";
import {
  createBottomTabNavigator,
} from "@react-navigation/bottom-tabs";

import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

// Import Screens
import PackageDelivery from "../PackageDelivery";
import OrdersScreen from "../OrdersScreen";
import ProfileScreen from "../ProfileScreen";
import FindingRiderScreen from "../FindingRiderScreen";
import DeliveryTrackingScreen from "../DeliveryTrackingScreen";

// Import Currency Initializer
import { initCurrencyPreference } from "../../utils/currency";

// Root Stack Parameter Types
export type CustomerStackParamList = {
  MainTabs: undefined;
  PackageDelivery: undefined;
  BuyForMe: undefined;

  FindingRider: {
    orderId: string;
    serviceType?: "delivery" | "shopping";
    pickup?: string;
    dropoff?: string;
    pickupCoords?: [number, number];
    dropoffCoords?: [number, number];
    distanceKm?: number;
    vehicleId?: string;
    vehicleType?: string;
    price?: string;
    numericPrice?: number;
    dropoffPin?: string;
  };

  DeliveryTracking: {
    orderId: string;
    serviceType?: "delivery" | "shopping";
    dropoffPin?: string;
  };
};

// Bottom Tab Parameter Types
export type CustomerTabParamList = {
  Home: undefined;
  Orders: undefined;
  Profile: undefined;
};

interface CustomerTabsProps {
  onSwitchToRider?: () => void;
  onLogout?: () => void;
}

interface CustomerTabNavigatorProps {
  onSwitchToRider?: () => void;
  onLogout?: () => void;
}

const Tab = createBottomTabNavigator<CustomerTabParamList>();
const Stack = createNativeStackNavigator<CustomerStackParamList>();

// Bottom Tab Navigator
function CustomerTabNavigator({
  onSwitchToRider,
  onLogout,
}: CustomerTabNavigatorProps) {
  const insets = useSafeAreaInsets();

  const bottomPadding = Math.max(insets.bottom, 12);
  const totalBarHeight = 60 + bottomPadding;

  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: "#090D16",
          borderTopColor: "#1E293B",
          borderTopWidth: 1,
          height: totalBarHeight,
          paddingBottom: bottomPadding,
          paddingTop: 8,
          elevation: 0,
        },
        tabBarActiveTintColor: "#E11D48",
        tabBarInactiveTintColor: "#94A3B8",
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: "600",
        },
      }}
    >
      <Tab.Screen
        name="Home"
        component={PackageDelivery}
        options={{
          tabBarIcon: ({ color }) => (
            <Ionicons name="home" size={22} color={color} />
          ),
        }}
      />

      <Tab.Screen
        name="Orders"
        component={OrdersScreen}
        options={{
          tabBarIcon: ({ color }) => (
            <Ionicons name="document-text-outline" size={22} color={color} />
          ),
        }}
      />

      <Tab.Screen
        name="Profile"
        options={{
          tabBarIcon: ({ color }) => (
            <Ionicons name="person-outline" size={22} color={color} />
          ),
        }}
      >
        {(tabProps) => (
          <ProfileScreen
            {...tabProps}
            onSwitchToRider={onSwitchToRider}
            onLogout={onLogout}
          />
        )}
      </Tab.Screen>
    </Tab.Navigator>
  );
}

// Root Stack Navigator
export default function CustomerTabs({
  onSwitchToRider,
  onLogout,
}: CustomerTabsProps) {
  useEffect(() => {
    initCurrencyPreference().catch((err) =>
      console.log("Global currency init error:", err)
    );
  }, []);

  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        contentStyle: {
          backgroundColor: "#090D16",
        },
      }}
    >
      <Stack.Screen name="MainTabs">
        {() => (
          <CustomerTabNavigator
            onSwitchToRider={onSwitchToRider}
            onLogout={onLogout}
          />
        )}
      </Stack.Screen>
      <Stack.Screen name="PackageDelivery" component={PackageDelivery} />
      <Stack.Screen name="FindingRider" component={FindingRiderScreen} />
      <Stack.Screen name="DeliveryTracking" component={DeliveryTrackingScreen} />
    </Stack.Navigator>
  );
}