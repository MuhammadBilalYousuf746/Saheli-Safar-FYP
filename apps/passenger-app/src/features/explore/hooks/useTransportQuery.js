import { useCallback, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { transportErrorMessage } from "../services/transport.api";

// Loads discovery data when the screen gains focus and on demand (Retry,
// Refresh). Only the latest request may update the screen, so a slow older
// response never overwrites newer seat availability (SRS 4.5 Step 4).
// Data already shown stays visible while a refresh runs; if the refresh fails
// the error is shown and the old data is marked as not current.
export default function useTransportQuery(fetcher, deps) {
  const [state, setState] = useState({ data: null, loading: true, error: "", status: null });
  const sequence = useRef(0);
  const active = useRef(false);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(async () => {
    const attempt = ++sequence.current;
    setState((previous) => ({ ...previous, loading: true, error: "" }));
    try {
      const data = await fetcher();
      if (active.current && attempt === sequence.current) setState({ data, loading: false, error: "", status: null });
    } catch (error) {
      if (active.current && attempt === sequence.current) {
        setState((previous) => ({ ...previous, loading: false, error: transportErrorMessage(error), status: error?.status ?? null }));
      }
    }
  }, deps);

  useFocusEffect(useCallback(() => {
    active.current = true;
    void load();
    return () => { active.current = false; sequence.current++; };
  }, [load]));

  return { ...state, reload: load };
}
