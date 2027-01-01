import { firstFace, type PersonFace, tintOf } from './faces';

/** What stands for a person: the face they chose, else their photo, else a face of their own. */
export interface Look {
  /** False while they show the face that everyone starts with. */
  isChosen: boolean;
  face: PersonFace;
  tint: ReturnType<typeof tintOf>;
}

export function lookOf(user: string | undefined, chosen?: PersonFace, photo?: string): Look {
  const face = chosen ?? firstFace(user);
  return {
    isChosen: !!(chosen ?? photo),
    face,
    tint: tintOf(face),
  };
}
