/**
 * `gridnova/adapters`: data sources over OData v4, REST and GraphQL servers. Its own entry
 * point, so an app that does not import it pays nothing.
 *
 * ```ts
 * import { odataSource } from 'gridnova/adapters';
 * const orders = odataSource({ url: '/odata/Orders', columns });
 * createGrid(el, { columns, dataSource: orders, getRowId: (r) => r.Id });
 * ```
 */
export { odataSource, odataFilter, odataLiteral, odataName, odataQuery } from './odata';
export type { ODataSourceOptions } from './odata';
export { restSource } from './rest';
export type { RestSourceOptions, RestRequestParts } from './rest';
export { graphqlSource } from './graphql';
export type { GraphQLSourceOptions, GraphQLReadVariables } from './graphql';
export { requestFilter, type RequestFilter } from './filterTree';
export { AdapterError } from './http';
export type {
  AdapterOptions,
  AdapterSource,
  FieldInfo,
  FieldType,
  FilterLeaf,
  FilterNode,
} from './types';
