import { useSheets, type OpenSheet } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { Button, Icon, Sheet, toast } from '@tupa/controls';
import { nameToo } from '../core/actions';
import type { newFaces } from '../core/model';
import { FaceOf } from './face';
import { useLibrary } from './library';
import { PersonForm } from './person-form';

type NewFace = ReturnType<typeof newFaces>[number];

/** Someone from a trip: they are new, or somebody who is here under another name. */
export function NewFaceSheet({ face, open, onClose }: OpenSheet & { face: NewFace }) {
  const t = useTranslations('found');
  const store = useRecords();
  const show = useSheets();
  const { library, setQuiet } = useLibrary();
  const { name, emoji, trip } = face;
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={name}>
      <div className="p-found">
        <p>{t('on', { trip })}</p>
        <Button
          variant="primary"
          onClick={() => {
            onClose();
            show((sheet) => <PersonForm {...sheet} first={{ name, emoji }} />);
          }}
        >
          <Icon name="person-add" />
          {t('add', { name })}
        </Button>
        {library.people.length > 0 && (
          <>
            <h3 className="t-heading">{t('known')}</h3>
            <ul className="p-rows">
              {library.people.map((person) => (
                <li key={person.id}>
                  <button
                    type="button"
                    className="p-row"
                    onClick={() => {
                      onClose();
                      void nameToo(store, person, name).then((undo) =>
                        toast(t('same', { name, person: person.name }), {
                          onUndo: () => void undo(),
                        }),
                      );
                    }}
                  >
                    <FaceOf person={person} />
                    <span>
                      <b>{person.name}</b>
                      {person.relationship && <small>{person.relationship}</small>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <button
          type="button"
          className="p-fold"
          onClick={() => {
            onClose();
            setQuiet(name, true);
            toast(t('quiet', { name }), { onUndo: () => setQuiet(name, false) });
          }}
        >
          {t('ignore')}
        </button>
      </div>
    </Sheet>
  );
}
