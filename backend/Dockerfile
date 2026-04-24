# Use official Node image
FROM node:18

# Set working directory
WORKDIR /app

# Copy package files first (better caching)
COPY package*.json ./

# Install dependencies
RUN npm install

# Copy entire project
COPY . .

# Expose backend port (change if different)
EXPOSE 4000

# Start the app
CMD ["node", "src/index.js"]