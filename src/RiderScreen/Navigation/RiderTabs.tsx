import React from "react";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import RiderHomeScreen from "../RiderHomeScreen";
import RiderOrdersScreen from "../RiderOrdersScreen";
import RiderWalletScreen from "../WalletScreen";
import RiderProfileScreen from "../RiderProfileScreen";

export type RiderTabParamList = {
  RiderHome: undefined;
  RiderOrders: undefined;
  RiderWallet: undefined;
  RiderProfile: undefined;
};

interface RiderTabsProps {
  navigation?: any;
  onSwitchToCustomer?: () => void;
  onLogout?: () => void;
}

const Tab = createBottomTabNavigator<RiderTabParamList>();

export default function RiderTabs({
  navigation,
  onSwitchToCustomer,
  onLogout,
}: RiderTabsProps) {
  const insets = useSafeAreaInsets();

  const openTracker = (tabNav: any, orderPayload: any) => {
    const stackNav = navigation || tabNav.getParent?.() || tabNav;
    stackNav.navigate("ActiveOrderTracker", {
      order: orderPayload,
      orderId: orderPayload?.id,
      raw: orderPayload?.raw ?? orderPayload,
    });
  };

  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: "#E11D48",
        tabBarInactiveTintColor: "#64748B",
        tabBarStyle: {
          backgroundColor: "#090D16",
          borderTopColor: "#1E293B",
          height: 60 + (insets.bottom > 0 ? insets.bottom : 8),
          paddingBottom: insets.bottom > 0 ? insets.bottom : 8,
          paddingTop: 8,
        },
        tabBarLabelStyle: {
          fontSize: 10,
          fontWeight: "700",
        },
      }}
    >
      <Tab.Screen
        name="RiderHome"
        options={{
          title: "Dispatch",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="bicycle" size={size} color={color} />
          ),
        }}
      >
        {(props) => (
          <RiderHomeScreen
            {...props}
            onTopUp={() => props.navigation.navigate("RiderWallet")}
            onNavigateTab={(tab) => {
              if (tab === "profile") props.navigation.navigate("RiderProfile");
              if (tab === "history") props.navigation.navigate("RiderOrders");
              if (tab === "wallet") props.navigation.navigate("RiderWallet");
            }}
            onSimulateIncomingOrder={(orderPayload) =>
              openTracker(props.navigation, orderPayload)
            }
            onOpenActiveOrder={(orderPayload) =>
              openTracker(props.navigation, orderPayload)
            }
          />
        )}
      </Tab.Screen>

      <Tab.Screen
        name="RiderOrders"
        options={{
          title: "Deliveries",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="receipt" size={size} color={color} />
          ),
        }}
      >
        {(props) => (
          <RiderOrdersScreen
            {...props}
            onBack={() => props.navigation.navigate("RiderHome")}
            onSelectOrder={(order) => openTracker(props.navigation, order)}
          />
        )}
      </Tab.Screen>

      <Tab.Screen
        name="RiderWallet"
        options={{
          title: "Wallet",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="wallet" size={size} color={color} />
          ),
        }}
      >
        {(props) => (
          <RiderWalletScreen
            {...props}
            onBack={() => props.navigation.navigate("RiderHome")}
          />
        )}
      </Tab.Screen>

      <Tab.Screen
        name="RiderProfile"
        options={{
          title: "Account",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="person" size={size} color={color} />
          ),
        }}
      >
        {(props) => (
          <RiderProfileScreen
            {...props}
            onBack={() => props.navigation.navigate("RiderHome")}
            onWallet={() => props.navigation.navigate("RiderWallet")}
            onSwitchToCustomer={onSwitchToCustomer}
            onLogout={onLogout}
          />
        )}
      </Tab.Screen>
    </Tab.Navigator>
  );
}
