import React, { useState, useEffect, useCallback } from "react";
import { View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import NetInfo from "@react-native-community/netinfo";

import RiderHomeScreen from "../RiderHomeScreen";
import ActiveOrderTrackerScreen from "../ActiveOrderTrackerScreen";
import WalletScreen from "../WalletScreen";
import RiderProfileScreen from "../RiderProfileScreen";
import RiderOrdersScreen from "../RiderOrdersScreen";
import OfflineNotice from "../OfflineNotice";

type RiderRoute = "home" | "wallet" | "history" | "profile" | "active_order";

type Props = {
  onSwitchToCustomer?: () => void;
  onLogout?: () => void;
};

export default function RiderNavigator({
  onSwitchToCustomer = () => {},
  onLogout = () => {},
}: Props) {
  const [currentRoute, setCurrentRoute] = useState<RiderRoute>("home");
  const [activeOrderData, setActiveOrderData] = useState<any>(null);
  const [isConnected, setIsConnected] = useState(true);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      const online = Boolean(
        state.isConnected && state.isInternetReachable !== false
      );
      setIsConnected(online);
    });

    return () => unsubscribe();
  }, []);

  const handleNavigateTab = useCallback((tab: string) => {
    const validRoutes: RiderRoute[] = [
      "home",
      "wallet",
      "history",
      "profile",
      "active_order",
    ];
    if (validRoutes.includes(tab as RiderRoute)) {
      setCurrentRoute(tab as RiderRoute);
    }
  }, []);

  const handleAcceptOrder = useCallback((orderPayload?: any) => {
    const payload = orderPayload || {
      id: "CDX-94821",
      pickup: "Bola Matanmi St, Lekki Phase 1",
      dropoff: "Royal Garden Estate, Ajah",
      distance: "4.2 km",
      estimatedEarnings: "₦2,600",
      customerName: "Customer",
      customerPhone: "+2348000000000",
      packageType: "Documents & Laptop Box",
    };

    setActiveOrderData(payload);
    setCurrentRoute("active_order");
  }, []);

  const handleSelectHistoryOrder = useCallback(
    (order: any) => {
      if (!order) return;
      if (order.status === "active") {
        handleAcceptOrder(order);
        return;
      }
      console.log("Selected order detail:", order.id);
    },
    [handleAcceptOrder]
  );

  const handleLogoutPress = useCallback(async () => {
    try {
      await AsyncStorage.multiRemove(["access_token", "refresh_token"]);
    } catch (e) {
      console.error("Failed to clear tokens on logout:", e);
    }
    onLogout();
  }, [onLogout]);

  return (
    <View className="flex-1 bg-[#06090F]">
      {/* GLOBAL OFFLINE NOTICE BANNER */}
      <OfflineNotice isConnected={isConnected} />

      {/* DYNAMIC SCREEN ROUTER */}
      <View className="flex-1">
        {currentRoute === "home" && (
          <RiderHomeScreen
            onNavigateTab={handleNavigateTab}
            onSimulateIncomingOrder={handleAcceptOrder}
            onTopUp={() => setCurrentRoute("wallet")}
          />
        )}

        {currentRoute === "wallet" && (
          <WalletScreen onBack={() => setCurrentRoute("home")} />
        )}

        {currentRoute === "active_order" && (
          <ActiveOrderTrackerScreen
            order={activeOrderData}
            onBack={() => {
              setActiveOrderData(null);
              setCurrentRoute("home");
            }}
          />
        )}

        {currentRoute === "history" && (
          <RiderOrdersScreen
            onBack={() => setCurrentRoute("home")}
            onSelectOrder={handleSelectHistoryOrder}
          />
        )}

        {currentRoute === "profile" && (
          <RiderProfileScreen
            onBack={() => setCurrentRoute("home")}
            onSwitchToCustomer={onSwitchToCustomer}
            onLogout={handleLogoutPress}
          />
        )}
      </View>
    </View>
  );
}
