import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { CustomerStackParamList } from "./Navigation/CustomerTabs";
import api from "../api/client";
import { formatInternationalPrice } from "../utils/currency";

type OrderStatus = "active" | "completed" | "cancelled";

interface CustomerOrder {
  id: string;
  status: OrderStatus;
  stage: string;
  pickup: string;
  destination: string;
  amount: number;
}

export default function OrdersScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<CustomerStackParamList>>();

  const [filter, setFilter] = useState<OrderStatus>("active");
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Fetch orders from Django backend
  const fetchOrders = async () => {
    try {
      const response = await api.get("/orders/");
      const rawData = response.data.results || response.data || [];

      const mappedOrders: CustomerOrder[] = rawData.map((item: any) => {
        const rawStatus = (item.status || "").toUpperCase();
        let status: OrderStatus = "active";
        if (["DELIVERED", "COMPLETED"].includes(rawStatus)) {
          status = "completed";
        } else if (["CANCELLED", "REJECTED"].includes(rawStatus)) {
          status = "cancelled";
        }

        return {
          id: String(item.id),
          status,
          stage: item.stage || item.status_display || item.status || "In Progress",
          pickup: item.pickup_address || "Pickup Location",
          destination: item.dropoff_address || "Drop-off Location",
          amount: Number(
            item.dynamic_earnings ?? item.base_earnings ?? item.fare ?? item.price ?? 2500
          ),
        };
      });

      setOrders(mappedOrders);
    } catch (err) {
      console.log("Fetch orders error:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  // Refresh orders whenever the screen comes into focus
  useFocusEffect(
    useCallback(() => {
      fetchOrders();
    }, [])
  );

  const onRefresh = () => {
    setRefreshing(true);
    fetchOrders();
  };

  const filteredOrders = orders.filter((order) => order.status === filter);

  const handleTrackOrder = (order: CustomerOrder) => {
    if (order.status !== "active") return;
    navigation.navigate("DeliveryTracking", {
      orderId: order.id,
      serviceType: "delivery",
    });
  };

  const handleBookAgain = (_order: CustomerOrder) => {
    navigation.navigate("PackageDelivery");
  };

  const renderOrder = (order: CustomerOrder) => {
    return (
      <View
        key={order.id}
        className="bg-[#1E293B] rounded-[22px] p-4 mb-4 border border-[#334155]"
      >
        {/* Order header */}
        <View className="flex-row items-center justify-between mb-5">
          <View className="flex-row items-center flex-1">
            <View className="w-12 h-12 rounded-2xl bg-[#0284C720] items-center justify-center">
              <Ionicons name="cube" size={23} color="#38BDF8" />
            </View>

            <View className="ml-3 flex-1">
              <Text className="text-white text-[15px] font-extrabold">
                Package Delivery
              </Text>
              <Text className="text-[#94A3B8] text-xs mt-1">
                Order #{order.id}
              </Text>
            </View>
          </View>

          <View className="bg-[#0F172A] px-3 py-2 rounded-xl">
            <Text
              className={`text-[10px] font-extrabold ${
                order.status === "active"
                  ? "text-[#38BDF8]"
                  : order.status === "completed"
                  ? "text-[#34D399]"
                  : "text-[#FB7185]"
              }`}
            >
              {order.status.toUpperCase()}
            </Text>
          </View>
        </View>

        {/* Pickup */}
        <View className="flex-row items-center">
          <Ionicons name="radio-button-on" size={18} color="#38BDF8" />
          <View className="ml-3 flex-1">
            <Text className="text-[#64748B] text-xs">Pickup</Text>
            <Text className="text-white text-sm font-semibold mt-1" numberOfLines={1}>
              {order.pickup}
            </Text>
          </View>
        </View>

        <View className="w-[2px] h-5 bg-[#334155] ml-[8px] my-1" />

        {/* Drop-off */}
        <View className="flex-row items-center mb-5">
          <Ionicons name="location" size={18} color="#E11D48" />
          <View className="ml-3 flex-1">
            <Text className="text-[#64748B] text-xs">Drop-off</Text>
            <Text className="text-white text-sm font-semibold mt-1" numberOfLines={1}>
              {order.destination}
            </Text>
          </View>
        </View>

        {/* Order information */}
        <View className="border-t border-[#334155] pt-4 mb-4 flex-row justify-between">
          <View className="flex-1 mr-3">
            <Text className="text-[#94A3B8] text-xs mb-1">Order status</Text>
            <Text className="text-white text-xs font-semibold" numberOfLines={1}>
              {order.stage}
            </Text>
          </View>

          <View className="items-end">
            <Text className="text-[#94A3B8] text-xs mb-1">Delivery fee</Text>
            <Text className="text-white text-base font-extrabold">
              {formatInternationalPrice(order.amount)}
            </Text>
          </View>
        </View>

        {/* Order action */}
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() =>
            order.status === "active"
              ? handleTrackOrder(order)
              : handleBookAgain(order)
          }
          className={`py-4 rounded-2xl flex-row items-center justify-center ${
            order.status === "active" ? "bg-[#E11D48]" : "bg-[#0F172A]"
          }`}
        >
          <Ionicons
            name={order.status === "active" ? "navigate-outline" : "repeat-outline"}
            size={19}
            color="#FFFFFF"
          />
          <Text className="text-white font-bold text-sm mx-3">
            {order.status === "active" ? "View Delivery" : "Book Another Rider"}
          </Text>
          <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <View className="flex-1 bg-[#090D16]" style={{ paddingTop: insets.top }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: 18,
          paddingBottom: 35,
        }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#38BDF8" />
        }
      >
        {/* Header */}
        <View className="flex-row items-center justify-between mt-5 mb-5">
          <View>
            <Text className="text-white text-[28px] font-extrabold">My Orders</Text>
            <Text className="text-[#94A3B8] text-xs mt-1">
              Manage your package deliveries
            </Text>
          </View>

          <View className="w-12 h-12 rounded-2xl bg-[#1E293B] items-center justify-center">
            <Ionicons name="receipt-outline" size={24} color="#FFFFFF" />
          </View>
        </View>

        {/* Filters */}
        <View className="flex-row mb-6">
          {(["active", "completed", "cancelled"] as const).map((item, index) => (
            <TouchableOpacity
              key={item}
              onPress={() => setFilter(item)}
              activeOpacity={0.8}
              className={`flex-1 py-3 rounded-xl items-center ${
                index < 2 ? "mr-2" : ""
              } ${filter === item ? "bg-[#E11D48]" : "bg-[#1E293B]"}`}
            >
              <Text
                className={`text-xs font-bold ${
                  filter === item ? "text-white" : "text-[#94A3B8]"
                }`}
              >
                {item.charAt(0).toUpperCase() + item.slice(1)}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Orders Header count */}
        <View className="flex-row items-center justify-between mb-4">
          <Text className="text-white text-lg font-extrabold">
            {filter.charAt(0).toUpperCase() + filter.slice(1)} Orders
          </Text>
          <Text className="text-[#94A3B8] text-xs">{filteredOrders.length} orders</Text>
        </View>

        {loading ? (
          <View className="py-20 items-center justify-center">
            <ActivityIndicator size="large" color="#E11D48" />
            <Text className="text-slate-400 text-xs mt-3">Loading your orders...</Text>
          </View>
        ) : filteredOrders.length > 0 ? (
          filteredOrders.map(renderOrder)
        ) : (
          <View className="bg-[#1E293B] rounded-2xl items-center py-12 mb-5">
            <Ionicons name="file-tray-outline" size={45} color="#64748B" />
            <Text className="text-white font-bold text-base mt-3">
              No {filter} orders
            </Text>
            <Text className="text-[#94A3B8] text-xs mt-2">
              Your orders will appear here automatically.
            </Text>
          </View>
        )}

        {/* New booking */}
        <Text className="text-white text-lg font-extrabold mt-5 mb-4">
          Book Another Service
        </Text>

        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => navigation.navigate("PackageDelivery")}
          className="bg-[#1E293B] border border-[#334155] rounded-2xl p-4 flex-row items-center"
        >
          <View className="w-12 h-12 rounded-2xl bg-[#0284C720] items-center justify-center">
            <Ionicons name="cube-outline" size={26} color="#38BDF8" />
          </View>
          <View className="ml-4 flex-1">
            <Text className="text-white font-extrabold text-base">
              Package Delivery
            </Text>
            <Text className="text-[#94A3B8] text-xs mt-1">
              Send documents, parcels, or goods across town
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#64748B" />
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

// import React, { useState } from "react";
// import {
//   View,
//   Text,
//   ScrollView,
//   TouchableOpacity,
// } from "react-native";
// import { Ionicons } from "@expo/vector-icons";
// import { useSafeAreaInsets } from "react-native-safe-area-context";
// import { useNavigation } from "@react-navigation/native";
// import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
// import type { CustomerStackParamList } from "./Navigation/CustomerTabs";

// type OrderStatus = "active" | "completed" | "cancelled";

// interface CustomerOrder {
//   id: string;
//   status: OrderStatus;
//   stage: string;
//   pickup: string;
//   destination: string;
//   amount: number;
// }

// const demoOrders: CustomerOrder[] = [
//   {
//     id: "DEMO-CDX-001",
//     status: "active",
//     stage: "Rider in transit",
//     pickup: "Lekki Phase 1",
//     destination: "Victoria Island",
//     amount: 2500,
//   },
//   {
//     id: "DEMO-CDX-003",
//     status: "completed",
//     stage: "Delivered",
//     pickup: "Chevron",
//     destination: "Lekki Phase 1",
//     amount: 1800,
//   },
// ];

// export default function OrdersScreen() {
//   const insets = useSafeAreaInsets();
//   const navigation = useNavigation<NativeStackNavigationProp<CustomerStackParamList>>();

//   const [filter, setFilter] = useState<OrderStatus>("active");

//   const filteredOrders = demoOrders.filter(
//     (order) => order.status === filter
//   );

//   const handleTrackOrder = (order: CustomerOrder) => {
//     if (order.status !== "active") return;
//     // Pass the orderId directly to the tracking screen
//     navigation.navigate("DeliveryTracking", {
//       orderId: order.id,
//       serviceType: "delivery",
//     });
//   };

//   const handleBookAgain = (_order: CustomerOrder) => {
//     // Direct them to book a new rider
//     navigation.navigate("PackageDelivery");
//   };

//   const renderOrder = (order: CustomerOrder) => {
//     return (
//       <View
//         key={order.id}
//         className="bg-[#1E293B] rounded-[22px] p-4 mb-4 border border-[#334155]"
//       >
//         {/* Order header */}
//         <View className="flex-row items-center justify-between mb-5">
//           <View className="flex-row items-center flex-1">
//             <View className="w-12 h-12 rounded-2xl bg-[#0284C720] items-center justify-center">
//               <Ionicons
//                 name="cube"
//                 size={23}
//                 color="#38BDF8"
//               />
//             </View>

//             <View className="ml-3 flex-1">
//               <Text className="text-white text-[15px] font-extrabold">
//                 Package Delivery
//               </Text>

//               <Text className="text-[#94A3B8] text-xs mt-1">
//                 {order.id}
//               </Text>
//             </View>
//           </View>

//           <View className="bg-[#0F172A] px-3 py-2 rounded-xl">
//             <Text
//               className={`text-[10px] font-extrabold ${
//                 order.status === "active"
//                   ? "text-[#38BDF8]"
//                   : order.status === "completed"
//                   ? "text-[#34D399]"
//                   : "text-[#FB7185]"
//               }`}
//             >
//               {order.status.toUpperCase()}
//             </Text>
//           </View>
//         </View>

//         {/* Pickup */}
//         <View className="flex-row items-center">
//           <Ionicons
//             name="radio-button-on"
//             size={18}
//             color="#38BDF8"
//           />

//           <View className="ml-3 flex-1">
//             <Text className="text-[#64748B] text-xs">
//               Pickup
//             </Text>
//             <Text className="text-white text-sm font-semibold mt-1">
//               {order.pickup}
//             </Text>
//           </View>
//         </View>

//         <View className="w-[2px] h-5 bg-[#334155] ml-[8px] my-1" />

//         {/* Drop-off */}
//         <View className="flex-row items-center mb-5">
//           <Ionicons
//             name="location"
//             size={18}
//             color="#E11D48"
//           />

//           <View className="ml-3 flex-1">
//             <Text className="text-[#64748B] text-xs">
//               Drop-off
//             </Text>
//             <Text className="text-white text-sm font-semibold mt-1">
//               {order.destination}
//             </Text>
//           </View>
//         </View>

//         {/* Order information */}
//         <View className="border-t border-[#334155] pt-4 mb-4 flex-row justify-between">
//           <View className="flex-1 mr-3">
//             <Text className="text-[#94A3B8] text-xs mb-1">
//               Order status
//             </Text>
//             <Text className="text-white text-xs font-semibold">
//               {order.stage}
//             </Text>
//           </View>

//           <View className="items-end">
//             <Text className="text-[#94A3B8] text-xs mb-1">
//               Delivery fee
//             </Text>
//             <Text className="text-white text-base font-extrabold">
//               {`₦${order.amount.toLocaleString("en-NG")}`}
//             </Text>
//           </View>
//         </View>

//         {/* Order action */}
//         <TouchableOpacity
//           activeOpacity={0.85}
//           onPress={() =>
//             order.status === "active"
//               ? handleTrackOrder(order)
//               : handleBookAgain(order)
//           }
//           className={`py-4 rounded-2xl flex-row items-center justify-center ${
//             order.status === "active"
//               ? "bg-[#E11D48]"
//               : "bg-[#0F172A]"
//           }`}
//         >
//           <Ionicons
//             name={
//               order.status === "active"
//                 ? "navigate-outline"
//                 : "repeat-outline"
//             }
//             size={19}
//             color="#FFFFFF"
//           />

//           <Text className="text-white font-bold text-sm mx-3">
//             {order.status === "active"
//               ? "View Delivery"
//               : "Book Another Rider"}
//           </Text>

//           <Ionicons
//             name="arrow-forward"
//             size={18}
//             color="#FFFFFF"
//           />
//         </TouchableOpacity>
//       </View>
//     );
//   };

//   return (
//     <View
//       className="flex-1 bg-[#090D16]"
//       style={{ paddingTop: insets.top }}
//     >
//       <ScrollView
//         showsVerticalScrollIndicator={false}
//         contentContainerStyle={{
//           paddingHorizontal: 18,
//           paddingBottom: 35,
//         }}
//       >
//         {/* Header */}
//         <View className="flex-row items-center justify-between mt-5 mb-5">
//           <View>
//             <Text className="text-white text-[28px] font-extrabold">
//               My Orders
//             </Text>

//             <Text className="text-[#94A3B8] text-xs mt-1">
//               Manage your package deliveries
//             </Text>
//           </View>

//           <View className="w-12 h-12 rounded-2xl bg-[#1E293B] items-center justify-center">
//             <Ionicons
//               name="receipt-outline"
//               size={24}
//               color="#FFFFFF"
//             />
//           </View>
//         </View>

//         {/* Demo information */}
//         <View className="flex-row items-center bg-[#0F172A] rounded-xl p-3 mb-5">
//           <Ionicons
//             name="information-circle-outline"
//             size={18}
//             color="#38BDF8"
//           />
//           <Text className="text-[#94A3B8] text-xs ml-2 flex-1">
//             Demo orders. Real bookings will appear here
//             after backend integration.
//           </Text>
//         </View>

//         {/* Filters */}
//         <View className="flex-row mb-6">
//           {(
//             ["active", "completed", "cancelled"] as const
//           ).map((item, index) => (
//             <TouchableOpacity
//               key={item}
//               onPress={() => setFilter(item)}
//               activeOpacity={0.8}
//               className={`flex-1 py-3 rounded-xl items-center ${
//                 index < 2 ? "mr-2" : ""
//               } ${
//                 filter === item
//                   ? "bg-[#E11D48]"
//                   : "bg-[#1E293B]"
//               }`}
//             >
//               <Text
//                 className={`text-xs font-bold ${
//                   filter === item
//                     ? "text-white"
//                     : "text-[#94A3B8]"
//                 }`}
//               >
//                 {item.charAt(0).toUpperCase() +
//                   item.slice(1)}
//               </Text>
//             </TouchableOpacity>
//           ))}
//         </View>

//         {/* Orders */}
//         <View className="flex-row items-center justify-between mb-4">
//           <Text className="text-white text-lg font-extrabold">
//             {filter.charAt(0).toUpperCase() +
//               filter.slice(1)}{" "}
//             Orders
//           </Text>

//           <Text className="text-[#94A3B8] text-xs">
//             {filteredOrders.length} orders
//           </Text>
//         </View>

//         {filteredOrders.length > 0 ? (
//           filteredOrders.map(renderOrder)
//         ) : (
//           <View className="bg-[#1E293B] rounded-2xl items-center py-12 mb-5">
//             <Ionicons
//               name="file-tray-outline"
//               size={45}
//               color="#64748B"
//             />

//             <Text className="text-white font-bold text-base mt-3">
//               No {filter} orders
//             </Text>

//             <Text className="text-[#94A3B8] text-xs mt-2">
//               Your orders will appear here.
//             </Text>
//           </View>
//         )}

//         {/* New booking */}
//         <Text className="text-white text-lg font-extrabold mt-5 mb-4">
//           Book Another Service
//         </Text>

//         <TouchableOpacity
//           activeOpacity={0.8}
//           onPress={() =>
//             navigation.navigate("PackageDelivery")
//           }
//           className="bg-[#1E293B] border border-[#334155] rounded-2xl p-4 flex-row items-center"
//         >
//           <View className="w-12 h-12 rounded-2xl bg-[#0284C720] items-center justify-center">
//             <Ionicons
//               name="cube-outline"
//               size={26}
//               color="#38BDF8"
//             />
//           </View>
//           <View className="ml-4 flex-1">
//             <Text className="text-white font-extrabold text-base">
//               Package Delivery
//             </Text>
//             <Text className="text-[#94A3B8] text-xs mt-1">
//               Send documents, parcels, or goods across town
//             </Text>
//           </View>
//           <Ionicons name="chevron-forward" size={18} color="#64748B" />
//         </TouchableOpacity>
//       </ScrollView>
//     </View>
//   );
// }