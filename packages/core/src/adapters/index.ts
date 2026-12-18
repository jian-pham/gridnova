/**
 * `gridnova/adapters`: data sources over OData v4, REST and GraphQL servers, with a save
 * handler for each. Its own entry point, so an app that does not import it pays nothing.
 *
 * ```ts
 * import { odataSource } from 'gridnova/adapters';
 * const orders = odataSource({ url: '/odata/Orders', columns, key: 'Id' });
 * createGrid(el, { columns, dataSource: orders, onSave: orders.save, getRowId: (r) => r.Id });
 * ```
 */
export { odataSource, odataFilter, odataLiteral, odataName, odataQuery } from './odata';
export type { ODataSourceOptions } from './odata';
export { restSource } from './rest';
export type { RestSourceOptions, RestRequestParts, RestCall } from './rest';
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
  LocaleTextLike,
  SaveOperation,
  SaveOutcome,
} from './types';
