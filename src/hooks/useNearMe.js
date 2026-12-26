import { useCallback, useEffect, useRef, useState } from 'react';
import { isValidCoordinate } from '../utils/mapCoordinates';

export function useNearMe(onTarget) {
  const generation = useRef(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // getCurrentPosition has no cancellation API. Ignore late answers after
  // a search, filter change, new request, or navigation.
  const cancel = useCallback(() => {
    generation.current++;
    setError(null);
    setLoading(false);
  }, []);

  useEffect(() => () => { generation.current++; }, []);

  const locate = useCallback(() => {
    const request = ++generation.current;
    setLoading(true);
    setError(null);
    const fail = error => {
      if (request !== generation.current) return;
      setError(error?.message || 'Could not get your location.');
      setLoading(false);
    };
    try {
      if (!navigator.geolocation) return fail({ message: 'Geolocation is not available in this browser.' });
      navigator.geolocation.getCurrentPosition(
        position => {
          if (request !== generation.current) return;
          const target = { lat: position?.coords?.latitude, lng: position?.coords?.longitude, nonce: request };
          if (!isValidCoordinate(target)) return fail();
          onTarget(target);
          setLoading(false);
        },
        fail,
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
      );
    } catch (error) {
      fail(error);
    }
  }, [onTarget]);

  return { loading, error, locate, cancel };
}
