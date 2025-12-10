/**
 * GraphQL fetch utility for Cloudflare Workers
 *
 * This is a lightweight replacement for graphql-request that works in Workers.
 * It provides the same interface for making GraphQL queries and mutations.
 */

export interface GraphQLError {
  message: string;
  locations?: Array<{ line: number; column: number }>;
  path?: string[];
  extensions?: Record<string, any>;
}

export interface GraphQLResponse<T = any> {
  data?: T;
  errors?: GraphQLError[];
}

export class GraphQLClient {
  private url: string;
  private headers: HeadersInit;

  constructor(url: string, options?: { headers?: HeadersInit }) {
    this.url = url;
    this.headers = options?.headers || {};
  }

  async request<T = any>(
    query: string,
    variables?: Record<string, any>
  ): Promise<T> {
    const response = await fetch(this.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...this.headers,
      },
      body: JSON.stringify({
        query,
        variables: variables || undefined,
      }),
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const result: GraphQLResponse<T> = await response.json();

    if (result.errors && result.errors.length > 0) {
      const errorMessages = result.errors.map(e => e.message).join(", ");
      throw new Error(`GraphQL Error: ${errorMessages}`);
    }

    if (!result.data) {
      throw new Error("GraphQL response missing data");
    }

    return result.data;
  }

  setHeaders(headers: HeadersInit): this {
    this.headers = { ...this.headers, ...headers };
    return this;
  }

  setHeader(key: string, value: string): this {
    this.headers = { ...this.headers, [key]: value };
    return this;
  }
}

/**
 * Template tag function for GraphQL queries (compatible with gql from graphql-request)
 * In Workers, this just returns the string as-is
 */
export function gql(strings: TemplateStringsArray, ...values: any[]): string {
  return strings.reduce((result, str, i) => {
    return result + str + (values[i] || '');
  }, '');
}
