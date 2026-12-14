import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const dummyCatalog = [
  {
    catalogNumber: 12,
    name: 'IQIYI PRIVATE PREMIUM 1 BULAN',
    category: 'Streaming',
    description: 'Akun private 1 bulan penuh, garansi aktif, resolusi hingga 4K.',
    price: 13000,
    stock: 33,
    tags: ['streaming', 'iqiyi', 'private', 'film', 'drama'],
  },
  {
    catalogNumber: 13,
    name: 'IQIYI 1 TAHUN SHARING PREMIUM',
    category: 'Streaming',
    description: 'Paket sharing hemat durasi 1 tahun.',
    price: 6500,
    stock: 0, // Sengaja 0 untuk mendemonstrasikan nomor ini tidak muncul di tombol angka
    tags: ['streaming', 'iqiyi', 'sharing', 'murah'],
  },
  {
    catalogNumber: 14,
    name: 'WETV 6 USER 1 BULAN NO RENEW',
    category: 'Streaming',
    description: 'Sharing 6 user aktif 1 bulan, cocok untuk nonton santai.',
    price: 4000,
    stock: 41,
    tags: ['streaming', 'wetv', 'sharing', 'murah'],
  },
  {
    catalogNumber: 15,
    name: 'WETV PRIVATE 1 BULAN NO RENEW',
    category: 'Streaming',
    description: 'Akun private WeTV 1 bulan tanpa gangguan user lain.',
    price: 15000,
    stock: 8,
    tags: ['streaming', 'wetv', 'private'],
  },
  {
    catalogNumber: 16,
    name: 'NETFLIX 1P1U UHD 1 BULAN',
    category: 'Streaming',
    description: '1 Profil 1 User kualitas 4K UHD, anti hold, support semua device.',
    price: 28000,
    stock: 19,
    tags: ['streaming', 'netflix', '4k', 'uhd', 'film'],
  },
  {
    catalogNumber: 17,
    name: 'YOUTUBE PREMIUM FAMILY PLAN 1 BULAN',
    category: 'Streaming',
    description: 'Invite family plan bebas iklan + sudah termasuk YouTube Music.',
    price: 9000,
    stock: 25,
    tags: ['youtube', 'musik', 'video', 'bebas iklan', 'murah'],
  },
  {
    catalogNumber: 20,
    name: 'SPOTIFY PREMIUM INDIVIDUAL 1 BULAN',
    category: 'Music',
    description: 'Akun individual bebas iklan, bisa download offline.',
    price: 18000,
    stock: 14,
    tags: ['musik', 'spotify', 'individual', 'lagu'],
  },
  {
    catalogNumber: 21,
    name: 'CANVA PRO EDU 1 TAHUN',
    category: 'Design & Productivity',
    description: 'Akses fitur Pro Canva untuk desain cepat via invite email.',
    price: 12000,
    stock: 50,
    tags: ['desain', 'canva', 'produktif', 'murah'],
  },
  {
    catalogNumber: 26,
    name: 'CAPCUT PRO PRIVATE 1 BULAN',
    category: 'Design & Productivity',
    description: 'Edit video tanpa watermark dengan seluruh efek & AI Pro.',
    price: 22000,
    stock: 11,
    tags: ['video', 'editing', 'capcut', 'desain', 'private'],
  },
  {
    catalogNumber: 32,
    name: 'HBO GO MAX 1 BULAN PRIVATE ULTIMATE',
    category: 'Streaming',
    description: 'Akun private HBO Go Max Ultimate, kualitas gambar maksimal.',
    price: 43000,
    stock: 3,
    tags: ['streaming', 'hbo', 'private', 'ultimate', 'film'],
  },
  {
    catalogNumber: 35,
    name: 'APPLE MUSIC INDPLAN 1 BULAN ACC SELLER',
    category: 'Music',
    description: 'Akun siap pakai dari seller untuk Apple Music 1 bulan.',
    price: 3000,
    stock: 0, // Contoh stok habis
    tags: ['musik', 'apple music', 'murah'],
  },
  {
    catalogNumber: 41,
    name: 'CHATGPT PLUS SHARING 1 BULAN',
    category: 'AI & Tools',
    description: 'Akses model AI premium untuk kerja, coding, dan riset.',
    price: 35000,
    stock: 7,
    tags: ['ai', 'chatgpt', 'produktif', 'coding'],
  },
];

async function main() {
  console.log('Seeding dummy catalog items...');

  for (const item of dummyCatalog) {
    await prisma.catalogItem.upsert({
      where: { catalogNumber: item.catalogNumber },
      update: {
        name: item.name,
        category: item.category,
        description: item.description,
        price: item.price,
        stock: item.stock,
        tags: item.tags,
        isActive: true,
      },
      create: item,
    });
  }

  console.log(`Seeded ${dummyCatalog.length} dummy catalog items.`);
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
