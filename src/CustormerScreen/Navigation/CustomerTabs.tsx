import React, { useEffect } from "react";
import { Alert } from "react-native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import PackageDelivery from "../PackageDelivery";
import OrdersScreen from "../OrdersScreen";
import ProfileScreen from "../ProfileScreen";
import FindingRiderScreen from "../FindingRiderScreen";
import DeliveryTrackingScreen from "../DeliveryTrackingScreen";

import { initCurrencyPreference } from "../../utils/currency";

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

export type CustomerTabParamList = {
  Home: undefined;
  Orders: undefined;
  Profile: undefined;
};

interface CustomerTabsProps {
  onSwitchToRider?: () => void;
  onLogout?: () => void;
}

const Tab = createBottomTabNavigator<CustomerTabParamList>();
const Stack = createNativeStackNavigator<CustomerStackParamList>();

// Context so ProfileScreen can be passed directly via `component={ProfileTabScreen}`
const CustomerActionsContext = React.createContext<{
  onSwitchToRider?: () => void;
  onLogout?: () => void;
}>({});

function ProfileTabScreen({ navigation }: any) {
  const { onSwitchToRider, onLogout } = React.useContext(CustomerActionsContext);

  return (
    <ProfileScreen
      onBack={() => navigation.navigate("Home")}
      onEditProfile={() =>
        Alert.alert("Profile", "Tap your profile photo to update it.")
      }
      onAddresses={() => navigation.navigate("Home")}
      onPaymentMethods={() =>
        Alert.alert("Payment Methods", "Direct rider transfer & cash supported.")
      }
      onCurrency={() => Alert.alert("Currency", "Currently set to NGN (₦).")}
      onNotifications={() =>
        Alert.alert("Notifications", "No new delivery alerts.")
      }
      onPrivacy={() =>
        Alert.alert("Privacy & Security", "Your account data is protected.")
      }
      onSupport={() =>
        Alert.alert("Support", "Reach out to CodaExpress dispatch support.")
      }
      onAbout={() =>
        Alert.alert("About CodaExpress", "CodaExpress Delivery v2.8.0")
      }
      onSwitchToRider={onSwitchToRider}
      onLogout={onLogout}
    />
  );
}

function CustomerTabNavigator() {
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
        component={ProfileTabScreen}
        options={{
          tabBarIcon: ({ color }) => (
            <Ionicons name="person-outline" size={22} color={color} />
          ),
        }}
      />
    </Tab.Navigator>
  );
}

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
    <CustomerActionsContext.Provider value={{ onSwitchToRider, onLogout }}>
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
          contentStyle: {
            backgroundColor: "#090D16",
          },
        }}
      >
        <Stack.Screen name="MainTabs" component={CustomerTabNavigator} />
        <Stack.Screen name="PackageDelivery" component={PackageDelivery} />
        <Stack.Screen name="FindingRider" component={FindingRiderScreen} />
        <Stack.Screen
          name="DeliveryTracking"
          component={DeliveryTrackingScreen}
        />
      </Stack.Navigator>
    </CustomerActionsContext.Provider>
  );
}
