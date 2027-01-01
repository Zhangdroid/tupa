import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { SettingsLink } from '@tupa/app-web/settings';
import { PeopleSettings } from '../app/bring';

export const Route = createFileRoute('/settings')({
  component: function Settings() {
    return <SettingsLink navigate={useNavigate()} panel={PeopleSettings} />;
  },
});
