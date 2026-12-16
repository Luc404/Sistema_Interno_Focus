# Estágio 1: build da aplicação React com Vite
FROM node:22-alpine AS builder

# Variável de build embutida no momento da compilação do Vite
ARG VITE_API_URL=http://localhost:8080/api
ENV VITE_API_URL=$VITE_API_URL

WORKDIR /app

# Instala dependências
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# Copia o restante do código e gera o build de produção
COPY . .
RUN npm run build

# Estágio 2: serve os arquivos estáticos com nginx (leve e pronto para produção)
FROM nginx:alpine

COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
