import { useEffect, useRef } from "react";
import * as Location from "expo-location";
import apiClient from "../api/client";

type HeartbeatOptions = {
  isOnline: boolean;
  intervalMs?: number;
};

export function useRiderLocationHeartbeat({
  isOnline,
  intervalMs = 5000,
}: HeartbeatOptions) {
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (!isOnline) {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    let cancelled = false;

    const sendHeartbeat = async () => {
      if (cancelled || inFlightRef.current) return;
      inFlightRef.current = true;

      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== "granted") return;

        const pos = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });

        if (cancelled) return;

        await apiClient.patch("riders/location/", {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          is_available: true,
        });
      } catch (err) {
        console.log("Rider location heartbeat error:", err);
      } finally {
        inFlightRef.current = false;
      }
    };

    sendHeartbeat();
    timerRef.current = setInterval(sendHeartbeat, intervalMs);

    return () => {
      cancelled = true;
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isOnline, intervalMs]);
}
