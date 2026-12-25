import { SignInLink } from './user.model';
import { MediaType } from './media.model';

/** Pages are this many units wide and high; positions and sizes on them are in these units. */
export const PAGE_WIDTH = 1200;
export const PAGE_HEIGHT = 900;
export const MAX_PAGES = 60;
export const MAX_ELEMENTS = 80;
export const ALBUM_TITLE_MAX_LENGTH = 150;
export const ALBUM_DESCRIPTION_MAX_LENGTH = 2000;
export const SONG_MAX_BYTES = 50 * 1024 * 1024;

export interface AlbumBackground {
  /** #rrggbb, lower case. */
  color: string;
  /** See PATTERNS in shared/album-themes.ts. */
  pattern: string | null;
  /** What moves over it, behind the elements: see EFFECTS in shared/album-themes.ts. */
  animation: string | null;
}

export interface AlbumFrame {
  /** See FRAMES in shared/album-themes.ts. */
  style: string;
  color: string;
  /** 0 to 80 page units. */
  width: number;
}

/**
 * The part of a picture that shows in its frame. The picture always fills the frame; `zoom` (1 to MAX_CROP_ZOOM)
 * enlarges it from there, and `x`/`y` (0 to 1) say how far across what sticks out the frame lies: 0 shows the
 * left/upper edge, 1 the right/lower one.
 */
export interface AlbumCrop {
  x: number;
  y: number;
  zoom: number;
}
export const MAX_CROP_ZOOM = 5;

/** The part of a video that plays, in milliseconds from its start. */
export interface VideoTrim {
  startMs: number;
  endMs: number;
}
export const MIN_TRIM_MS = 500;

interface PlacedElement {
  id: string;
  /** Upper left corner before turning by `rotation` degrees around the centre. */
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

export interface MediaElement extends PlacedElement {
  kind: 'MEDIA';
  mediaId: string;
  frame: AlbumFrame | null;
  /** Null: the middle, as large as it takes to fill the frame. */
  crop: AlbumCrop | null;
  /** Videos; null: all of it. The file is always the whole one, see VideoPartDirective. */
  trim: VideoTrim | null;
  caption: string | null;
}

export interface StickerElement extends PlacedElement {
  kind: 'STICKER';
  /** "theme/name", a file in public/album/stickers. */
  sticker: string;
}

export interface TextElement extends PlacedElement {
  kind: 'TEXT';
  text: string;
  /** See FONTS in shared/album-themes.ts. */
  font: string;
  fontSize: number;
  color: string;
}

/** Something on a page (photo-service AlbumElementDto). Later elements lie on top. */
export type AlbumElement = MediaElement | StickerElement | TextElement;

export interface AlbumPage {
  id: string;
  background: AlbumBackground;
  /** How it appears when turned to: see TRANSITIONS in shared/album-themes.ts. Null: the default. */
  transition: string | null;
  elements: AlbumElement[];
}

/** The look the site takes on while the album is open; null keeps the viewer's own. See ThemeService. */
export interface AlbumSiteTheme {
  palette: string | null;
  brightness: 'light' | 'dark' | null;
}

/** TUNE: a built-in one (shared/album-tunes.ts); SONGS: the uploaded files, in order. */
export interface AlbumMusic {
  kind: 'NONE' | 'TUNE' | 'SONGS';
  tune: string | null;
}

/** A photo or video on the pages, as far as the caller may see it (photo-service AlbumDto.Item). */
export interface AlbumItem {
  id: string;
  type: MediaType;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  /** False: people the album is shared with don't see it. It isn't the album owner's own, and no admin opened it. */
  opened: boolean;
  /** Whose it is if not the album owner's; null otherwise, for people who can't edit, and until the first save. */
  ownerName: string | null;
  sensitive: boolean;
  /** Sensitive and sent without the PIN: all URLs are null. */
  locked: boolean;
  thumbUrl: string | null;
  previewUrl: string | null;
  clipUrl: string | null;
  /** Videos; null while the copy for album viewers is still being made. */
  playbackUrl: string | null;
}

export interface AlbumSong {
  id: string;
  filename: string;
  sizeBytes: number;
  url: string;
}

export interface SharingOption {
  id: number;
  name: string;
}

/** Groups and people, both sorted by name. */
export interface AlbumSharing {
  groups: SharingOption[];
  users: SharingOption[];
}

/** An album in the list (photo-service AlbumSummaryDto). */
export interface AlbumSummary {
  id: string;
  title: string;
  description: string | null;
  theme: string;
  ownerName: string;
  mine: boolean;
  canEdit: boolean;
  shared: boolean;
  pageCount: number;
  coverColor: string;
  coverUrl: string | null;
  updatedAt: string;
}

/** An album with everything needed to show it (photo-service AlbumDto). */
export interface Album {
  id: string;
  title: string;
  description: string | null;
  theme: string;
  siteTheme: AlbumSiteTheme;
  ownerName: string;
  mine: boolean;
  canEdit: boolean;
  version: number;
  pages: AlbumPage[];
  items: AlbumItem[];
  music: AlbumMusic;
  songs: AlbumSong[];
  /** Null unless `canEdit`. */
  sharing: AlbumSharing | null;
  createdAt: string;
  updatedAt: string;
}

export interface AlbumCreateRequest {
  title: string;
  theme: string;
  pages: AlbumPage[];
}

/** What the editor changes and saves as a whole. */
export interface AlbumContent {
  title: string;
  description: string | null;
  theme: string;
  siteTheme: AlbumSiteTheme;
  pages: AlbumPage[];
  music: AlbumMusic;
}

/** `version`: the one the changes are based on (409 if the album has changed since). */
export interface AlbumUpdateRequest extends AlbumContent {
  version: number;
}

export interface AlbumSharingRequest {
  groupIds: number[];
  userIds: number[];
}

/** Someone new the album is shared with, who signs in with the link. */
export interface AlbumGuest {
  album: Album;
  link: SignInLink;
}

/** Where to send a song's bytes, like UploadStart. */
export interface SongUploadStart {
  songId: string;
  partSize: number;
  parts: { partNumber: number; url: string }[];
  expiresAt: string;
}

/** An item as the server sends it while locked, for covering one that was loaded while unlocked. */
export function coveredItem(item: AlbumItem): AlbumItem {
  return item.sensitive && !item.locked
    ? { ...item, locked: true, thumbUrl: null, previewUrl: null, clipUrl: null, playbackUrl: null }
    : item;
}
