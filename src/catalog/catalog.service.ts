import { Injectable } from '@nestjs/common';
import { CatalogItem, OrderStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface PaginatedCatalogResult {
  items: CatalogItem[];
  page: number;
  totalPages: number;
  totalItems: number;
  availableNumbers: number[];
}

export interface CatalogSearchParams {
  keyword?: string;
  category?: string;
  maxPrice?: number;
  inStockOnly?: boolean;
}

/**
 * Provides catalog browsing, stock listing, search, and top-product queries.
 */
@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async getPaginatedCatalog(
    page = 1,
    pageSize = 5,
  ): Promise<PaginatedCatalogResult> {
    const where = { isActive: true };
    const [totalItems, availableRows] = await Promise.all([
      this.prisma.catalogItem.count({ where }),
      this.prisma.catalogItem.findMany({
        where: { isActive: true, stock: { gt: 0 } },
        select: { catalogNumber: true },
        orderBy: { catalogNumber: 'asc' },
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const safePage = Math.min(Math.max(1, page), totalPages);

    const items = await this.prisma.catalogItem.findMany({
      where,
      orderBy: { catalogNumber: 'asc' },
      skip: (safePage - 1) * pageSize,
      take: pageSize,
    });

    return {
      items,
      page: safePage,
      totalPages,
      totalItems,
      availableNumbers: availableRows.map((row) => row.catalogNumber),
    };
  }

  async getAllActiveItems(): Promise<CatalogItem[]> {
    return this.prisma.catalogItem.findMany({
      where: { isActive: true },
      orderBy: { catalogNumber: 'asc' },
    });
  }

  async findByCatalogNumber(
    catalogNumber: number,
  ): Promise<CatalogItem | null> {
    return this.prisma.catalogItem.findFirst({
      where: { catalogNumber, isActive: true },
    });
  }

  async findById(id: string): Promise<CatalogItem | null> {
    return this.prisma.catalogItem.findFirst({
      where: { id, isActive: true },
    });
  }

  async searchItems(params: CatalogSearchParams): Promise<CatalogItem[]> {
    const keyword = params.keyword?.trim();
    const category = params.category?.trim();

    return this.prisma.catalogItem.findMany({
      where: {
        isActive: true,
        ...(params.inStockOnly ? { stock: { gt: 0 } } : {}),
        ...(typeof params.maxPrice === 'number'
          ? { price: { lte: params.maxPrice } }
          : {}),
        ...(category
          ? { category: { contains: category, mode: 'insensitive' } }
          : {}),
        ...(keyword
          ? {
              OR: [
                { name: { contains: keyword, mode: 'insensitive' } },
                { description: { contains: keyword, mode: 'insensitive' } },
                { category: { contains: keyword, mode: 'insensitive' } },
                { tags: { has: keyword.toLowerCase() } },
              ],
            }
          : {}),
      },
      orderBy: { catalogNumber: 'asc' },
      take: 15,
    });
  }

  async getTopProducts(limit = 5): Promise<
    Array<{
      catalogNumber: number;
      name: string;
      price: number;
      stock: number;
      totalSold: number;
    }>
  > {
    const grouped = await this.prisma.orderItem.groupBy({
      by: ['catalogItemId'],
      where: {
        order: { status: OrderStatus.COMPLETED },
      },
      _sum: { quantity: true },
      orderBy: { _sum: { quantity: 'desc' } },
      take: limit,
    });

    if (grouped.length === 0) {
      return [];
    }

    const items = await this.prisma.catalogItem.findMany({
      where: { id: { in: grouped.map((g) => g.catalogItemId) } },
    });
    const itemMap = new Map(items.map((item) => [item.id, item]));

    return grouped
      .map((row) => {
        const item = itemMap.get(row.catalogItemId);
        if (!item) return null;
        return {
          catalogNumber: item.catalogNumber,
          name: item.name,
          price: item.price,
          stock: item.stock,
          totalSold: row._sum.quantity ?? 0,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  }
}
