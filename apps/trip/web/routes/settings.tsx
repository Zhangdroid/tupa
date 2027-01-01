import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useForms } from '../ui/forms/sheets';

/** Settings are a sheet over the first screen. The address stays, for links from elsewhere. */
export const Route = createFileRoute('/settings')({
  component: function Settings() {
    const open = useForms();
    const navigate = useNavigate();
    useEffect(() => {
      open({ kind: 'settings' });
      void navigate({ to: '/', replace: true });
    }, [navigate, open]);
    return null;
  },
});
