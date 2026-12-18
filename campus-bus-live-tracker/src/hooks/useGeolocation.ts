import { useCallback, useEffect, useRef, useState } from 'react';
import { APP_CONFIG } from '../config/busConfig';

export type GeolocationStatus =
  | 'prompt'
  | 'watching'
  | 'denied'
  | 'unavailable'
  | 'timeout'
  | 'unsupported';

export interface LiveCoordinates {
  latitude: number;
  longitude: number;
  accuracy: number;
  speed: number | null;
  heading: number | null;
  altitude: number | null;
}

export interface UseGeolocationResult {
  status: GeolocationStatus;
  coords: LiveCoordinates | null;
  errorMessage: string | null;
  lastUpdated: number | null;
  retry: () => void;
}

export function useGeolocation(enabled = true): UseGeolocationResult {
  const isSupported = typeof navigator !== 'undefined' && 'geolocation' in navigator;

  const [status, setStatus] = useState<GeolocationStatus>(() =>
    isSupported ? 'prompt' : 'unsupported'
  );
  const [coords, setCoords] = useState<LiveCoordinates | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(() =>
    isSupported ? null : 'Geolocation is not supported in this browser or WebView.'
  );
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const watchIdRef = useRef<number | null>(null);

  const clearWatch = useCallback(() => {
    if (watchIdRef.current !== null && isSupported) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, [isSupported]);

  useEffect(() => {
    if (!enabled) {
      clearWatch();
      return;
    }

    if (!isSupported) {
      setStatus('unsupported');
      setErrorMessage('Geolocation is not supported in this browser or WebView.');
      return;
    }

    setStatus((prev) => (prev === 'watching' && coords ? 'watching' : 'prompt'));
    setErrorMessage(null);

    const handleSuccess = (position: GeolocationPosition) => {
      setStatus('watching');
      setErrorMessage(null);
      setCoords({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy,
        speed: position.coords.speed,
        heading: position.coords.heading,
        altitude: position.coords.altitude,
      });
      setLastUpdated(position.timestamp || Date.now());
    };

    const handleError = (error: GeolocationPositionError) => {
      switch (error.code) {
        case error.PERMISSION_DENIED:
          setStatus('denied');
          setErrorMessage(
            'Location access was denied. Enable GPS permission in your device or browser settings to see your live position.'
          );
          break;
        case error.POSITION_UNAVAILABLE:
          setStatus('unavailable');
          setErrorMessage(
            'Your GPS signal is currently unavailable. Check that device Location Services are turned on.'
          );
          break;
        case error.TIMEOUT:
          setStatus('timeout');
          setErrorMessage(
            'GPS fix timed out. Move to an open area or tap Retry GPS.'
          );
          break;
        default:
          setStatus('unavailable');
          setErrorMessage(error.message || 'Unable to retrieve your live location.');
          break;
      }
    };

    watchIdRef.current = navigator.geolocation.watchPosition(
      handleSuccess,
      handleError,
      APP_CONFIG.geolocationOptions
    );

    return () => {
      clearWatch();
    };
  }, [enabled, attempt, isSupported, clearWatch]);

  const retry = useCallback(() => {
    clearWatch();
    setAttempt((n) => n + 1);
  }, [clearWatch]);

  return {
    status,
    coords,
    errorMessage,
    lastUpdated,
    retry,
  };
}
