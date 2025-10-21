# 💲 E-Commerce Platform (Microservices + Docker + JWT)

A fully containerized **Node.js + Express + MongoDB** e-commerce backend built using a **microservices architecture** and **Docker Compose**, featuring **JWT authentication (RS256)** and an **NGINX API gateway**.

This project is designed for scalability, modularity, and production readiness.
Each domain (User, Catalog, Cart, Order, Payment, Notification) runs as an independent microservice.

---

## 🚀 Features (Current Progress)

✅ **Microservices Architecture**
Each service runs independently with its own database access and API.

✅ **Docker & WSL2 Integration**
Runs natively inside Ubuntu (WSL2) with Docker Desktop on Windows.

✅ **MongoDB Containerized**
MongoDB runs as a managed container with an initialized database and user credentials.

✅ **User Service (JWT Auth)**

* Secure registration and login with Argon2 password hashing
* JWT authentication (RS256, asymmetric keys)
* RSA keypair stored safely in `/infra/secrets`
* `/auth/register`, `/auth/login`, `/me` endpoints
* Works both locally and behind NGINX gateway

✅ **API Gateway (NGINX)**

* Routes requests to `/api/<service>` automatically
* Handles traffic between containers internally
* Proxies real client requests securely

✅ **Catalog & Cart Services**

* Product listing, inventory tracking, and cart management
* Ready for JWT integration (currently being upgraded)

✅ **Stripe Payment Service (Dev Mode)**

* Payment intents created and confirmed through Stripe CLI
* Webhook support wired to gateway

---

## 🧩 Architecture Overview

```text
+-------------------------+
|       API Gateway       |
|     (NGINX Reverse Proxy)|
+-----------+-------------+
            |
            v
  +---------+---------+
  |  User Service     |  → MongoDB (users)
  |  JWT Auth (RS256) |
  +-------------------+
  +---------+---------+
  | Catalog Service   |  → MongoDB (products)
  +-------------------+
  | Cart Service      |  → MongoDB (cart items)
  +-------------------+
  | Order Service     |  → MongoDB (orders)
  +-------------------+
  | Payment Service   |  → Stripe API (test mode)
  +-------------------+
```

---

## 💣 Running Locally (Windows + WSL2 + Docker Desktop)

### 1️⃣ Prerequisites

* **Windows 10/11 + WSL2**
* **Docker Desktop** (with Ubuntu distro enabled)
* **Node.js 22+**
* **Stripe CLI** (for testing payments)

### 2️⃣ Clone Repository

```bash
git clone https://github.com/<your-username>/ecommerce-platform.git
cd ecommerce-platform
```

### 3️⃣ Directory Structure

```
ecommerce-platform/
│
├── infra/
│   ├── docker-compose.yml
│   ├── secrets/
│   │   ├── jwtRS256.key
│   │   └── jwtRS256.key.pub
│   └── gateway/
│       └── default.conf
│
├── services/
│   ├── user/
│   ├── catalog/
│   ├── cart/
│   ├── order/
│   ├── payment/
│   └── notification/
└── README.md
```

### 4️⃣ Generate RSA Keys (only once)

```bash
mkdir -p infra/secrets
openssl genrsa -out infra/secrets/jwtRS256.key 4096
openssl rsa -in infra/secrets/jwtRS256.key -pubout -out infra/secrets/jwtRS256.key.pub
chmod 644 infra/secrets/jwtRS256.key*
```

### 5️⃣ Start the stack

```bash
cd infra
docker compose up -d --build
```

Then check:

```bash
docker ps
curl http://localhost/api/user/health
```

---

## 🧠 Usage (Dev)

### Register User

```bash
curl -s -H "Content-Type: application/json" \
  -d '{"email":"test@example.com","password":"pass1234"}' \
  http://localhost/api/user/auth/register | jq
```

### Login User

```bash
TOKEN=$(curl -s -H "Content-Type: application/json" \
  -d '{"email":"test@example.com","password":"pass1234"}' \
  http://localhost/api/user/auth/login | jq -r .accessToken)
```

### Get User Info

```bash
curl -s -H "Authorization: Bearer $TOKEN" http://localhost/api/user/me | jq
```

---

## ⚙️ Environment Variables

Each service has its own `.env.docker` file.
Example for **User Service**:

```env
PORT=3001
MONGODB_URI=mongodb://appuser:apppass@mongo:27017/ecomm?authSource=ecomm
JWT_ISSUER=ecomm.local
JWT_AUDIENCE=ecomm.clients
JWT_PRIVATE_KEY_PATH=/run/secrets/jwtRS256.key
JWT_PUBLIC_KEY_PATH=/run/secrets/jwtRS256.key.pub
JWT_EXPIRES_IN=15m
```

---

## 🧪 Tooling

| Tool               | Purpose                              |
| ------------------ | ------------------------------------ |
| **Node.js 22**     | Runtime for all services             |
| **Express.js**     | REST APIs                            |
| **MongoDB**        | Document storage                     |
| **Docker Compose** | Service orchestration                |
| **NGINX**          | API gateway & load balancing         |
| **Stripe CLI**     | Local payment simulation             |
| **Argon2 + JOSE**  | Secure auth & JWT signing            |
| **WSL2 (Ubuntu)**  | Linux environment for Docker Desktop |

---

## 🟩 Next Steps (Roadmap)

* [ ] Apply JWT auth across Cart / Order / Payment
* [ ] Add centralized logging (ELK)
* [ ] Add Consul/Eureka service discovery
* [ ] Introduce Kubernetes manifests for scaling
* [ ] Add frontend (Next.js or Angular)

---

## 👨‍💻 Author

**Gustavo Rojas**
Full-Stack Software Developer
🇨🇦 Based in Edmonton, Alberta (via WHV)
🖥️ Specializing in React / Next.js / Angular / Node / Docker

---

## 📜 License

MIT License © 2025 Gustavo Rojas
