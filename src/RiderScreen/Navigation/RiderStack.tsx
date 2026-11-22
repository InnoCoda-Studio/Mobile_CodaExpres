import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import RiderTabs from "./RiderTabs";
import ActiveOrderTrackerScreen from "../ActiveOrderTrackerScreen";

export type RiderStackParamList = {
  RiderTabsMain: undefined;
  ActiveOrderTracker: {
    order?: any;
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
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="RiderTabsMain">
        {(stackProps) => (
          <RiderTabs
            {...stackProps}
            onSwitchToCustomer={onSwitchToCustomer}
            onLogout={onLogout}
          />
        )}
      </Stack.Screen>

      <Stack.Screen
        name="ActiveOrderTracker"
        component={ActiveOrderTrackerScreen}
        options={{ presentation: "fullScreenModal" }}
      />
    </Stack.Navigator>
  );
}