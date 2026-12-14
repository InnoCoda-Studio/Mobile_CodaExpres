import React, { useCallback } from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import RiderTabs from "./RiderTabs";
import ActiveOrderTrackerScreen from "../ActiveOrderTrackerScreen";

export type RiderStackParamList = {
  RiderTabsMain: undefined;
  ActiveOrderTracker: {
    order?: any;
    orderId?: string | number;
    raw?: any;
  };
};

interface RiderStackProps {
  onSwitchToCustomer?: () => void;
  onLogout?: () => void;
}

const Stack = createNativeStackNavigator<RiderStackParamList>();

export default function RiderStack({
  onSwitchToCustomer,
  onLogout,
}: RiderStackProps) {
  const renderRiderTabs = useCallback(
    ({ navigation }: any) => (
      <RiderTabs
        navigation={navigation}
        onSwitchToCustomer={onSwitchToCustomer}
        onLogout={onLogout}
      />
    ),
    [onLogout, onSwitchToCustomer]
  );

  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="RiderTabsMain">{renderRiderTabs}</Stack.Screen>

      <Stack.Screen
        name="ActiveOrderTracker"
        component={ActiveOrderTrackerScreen}
        options={{ presentation: "fullScreenModal" }}
      />
    </Stack.Navigator>
  );
}
