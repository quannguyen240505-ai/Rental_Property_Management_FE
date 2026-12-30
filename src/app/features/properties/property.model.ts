/** Matches Property Service JSON; no invented update/delete endpoint. */
import type { GalleryPhoto } from "../gallery/gallery-photo";

export interface PropertyItem {
  id: string;
  name: string;
  address: string;
  description: string | null;
  contactPhone: string | null;
  createdAt: string;
  updatedAt: string;
  coverPhoto?: GalleryPhoto | null;
  assignedStaffIds?: string[] | null;
  roomCount?: number | null;
  availableCount?: number | null;
  publicCount?: number | null;
}

export interface CreatePropertyRequest {
  photos?: GalleryPhoto[];
  name: string;
  address: string;
  description: string | null;
  contactPhone: string | null;
}
