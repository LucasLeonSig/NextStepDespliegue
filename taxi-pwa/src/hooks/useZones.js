import { useEffect, useMemo, useState } from 'react';
import { loadZones, getBoroughs } from '../data/nycZonesLoader.js';

export default function useZones() {
  const [zones, setZones] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;

    loadZones()
      .then((data) => {
        if (!active) return;
        setZones(data);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err);
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const boroughs = useMemo(() => getBoroughs(zones), [zones]);

  return { zones, boroughs, loading, error };
}
