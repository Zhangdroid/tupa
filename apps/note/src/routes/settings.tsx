import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useSheets } from '@tupa/app-web/form';
import { useEffect } from 'react';
import { NoteSettings } from '../app/bring';

/** Settings are a sheet over the first screen. The address stays, for links from elsewhere. */
export const Route = createFileRoute('/settings')({
  component: function Settings() {
    const show = useSheets();
    const navigate = useNavigate();
    useEffect(() => {
      show((sheet) => <NoteSettings {...sheet} />);
      void navigate({ to: '/', replace: true });
    }, [navigate, show]);
    return null;
  },
});
