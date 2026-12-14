import { DEMO_ROOM_PHOTOS } from '../public-rooms/room-demo-photos';
export type PhotoKind = 'OVERVIEW' | 'ROOM' | 'BATHROOM' | 'KITCHEN' | 'BALCONY' | 'OTHER';
export interface GalleryPhoto { kind: PhotoKind; src: string }
export interface DisplayPhoto { src: string; label: string; demo?: boolean }
export const PHOTO_LABELS: Record<PhotoKind, string> = {
  OVERVIEW: 'Tổng quan khu trọ', ROOM: 'Phòng chính / giường', BATHROOM: 'Nhà vệ sinh',
  KITCHEN: 'Khu bếp', BALCONY: 'Ban công', OTHER: 'Góc khác',
};
export function displayPhoto(p: GalleryPhoto): DisplayPhoto {
  return { src: p.src, label: PHOTO_LABELS[p.kind] ?? 'Ảnh phòng' };
}
export function demoRoomPhotos(roomId: string, propertyId: string): DisplayPhoto[] {
  const entry = DEMO_ROOM_PHOTOS[roomId.toLowerCase()];
  return entry?.propertyId === propertyId.toLowerCase() ? entry.photos.map(p => ({...p, demo:true})) : [];
}
export function demoPropertyCover(propertyId: string): DisplayPhoto | undefined {
  const entry = Object.values(DEMO_ROOM_PHOTOS).find(p => p?.propertyId === propertyId.toLowerCase());
  const photo = entry?.photos.find(p => p.src.includes('/exterior-'));
  return photo ? {...photo, demo:true} : undefined;
}
export async function compressPhoto(file: File): Promise<string> {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024 || file.size === 0) {
    throw new Error('Chỉ chọn JPG, PNG hoặc WebP, tối đa 12 MB mỗi ảnh.');
  }
  const image = await createImageBitmap(file);
  try {
    if (!image.width || !image.height || image.width * image.height > 40_000_000) throw new Error('Kích thước ảnh quá lớn.');
    const canvas = document.createElement('canvas');
    const scale = Math.min(1,1200/Math.max(image.width,image.height));
    canvas.width = Math.max(1,Math.round(image.width*scale)); canvas.height = Math.max(1,Math.round(image.height*scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh.');
    ctx.fillStyle='#fff'; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.drawImage(image,0,0,canvas.width,canvas.height);
    for (const quality of [.85,.72,.58,.42,.28]) {
      const data = canvas.toDataURL('image/jpeg',quality);
      if (data.startsWith('data:image/jpeg;base64,') && Math.floor(data.split(',')[1].length*3/4) <= 256*1024) return data;
    }
    throw new Error('Ảnh quá lớn sau khi nén. Hãy chọn ảnh nhỏ hơn.');
  } finally { image.close(); }
}
